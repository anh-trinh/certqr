import type { Logger } from "@aws-lambda-powertools/logger";
import { Created, type Route } from "../http/http-handler.ts";
import { jsonBody } from "../http/json-body.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { workspaceGuard } from "../workspaces/access.ts";
import type { MembershipReader } from "../workspaces/domain/repository.ts";
import { canIssue, CONSENT_VERSION, requireConsent } from "./domain/issue.ts";
import type {
  ClassRepository,
  IssueQueue,
  IssueRepository,
  JobTask,
} from "./domain/repository.ts";
import { pathId } from "./path-id.ts";

export interface IssueDependencies {
  classes: Pick<ClassRepository, "find" | "listStudents">;
  issues: IssueRepository;
  queue: IssueQueue;
  memberships: MembershipReader;
  logger: Logger;
  newId: () => string;
  newCertificateId: () => string;
  now: () => Date;
}

// Longer than three receives of one message (infra hides it 3 minutes each).
// A render that times out or runs out of memory records nothing itself.
const STALE_MS = 15 * 60 * 1000;

export function issueRoutes({
  classes,
  issues,
  queue,
  memberships,
  logger,
  newId,
  newCertificateId,
  now,
}: IssueDependencies): Record<string, Route> {
  const guard = workspaceGuard(memberships, logger);

  // Safe to repeat: students already in the job are not moved again, and
  // only unfinished tasks are queued again.
  const issue: Route = async (event) => {
    const { workspaceId, sub } = await guard(event, "certificates:issue");
    const classId = pathId(event, "classId");
    if (!(await classes.find(workspaceId, classId))) {
      throw new DomainError("not-found");
    }
    requireConsent(jsonBody(event));
    const students = await classes.listStudents(classId);
    const waiting = students.filter((s) => s.status === "pending" && !s.jobId);
    const started = students.some((s) => s.jobId);
    if (!canIssue(waiting) || (waiting.length === 0 && !started)) {
      throw new DomainError("conflict");
    }
    const consent = {
      version: CONSENT_VERSION,
      by: sub,
      at: now().toISOString(),
    };
    const id = await issues.startJob(workspaceId, classId, {
      jobId: newId(),
      consentVersion: consent.version,
      by: consent.by,
      at: consent.at,
    });
    const job = { id, workspaceId, classId, consent };
    await Promise.all(
      waiting.map((s) => issues.assign(job, s, newCertificateId())),
    );
    const tasks = await issues.tasks(id);
    await queue(
      tasks
        .filter((task) => task.state !== "done")
        .map(({ certificateId }) => ({ jobId: id, certificateId })),
    );
    logger.info("issue_queued", { classId, jobId: id, total: tasks.length });
    return new Created({ jobId: id, total: tasks.length });
  };

  const status: Route = async (event) => {
    const { workspaceId } = await guard(event, "jobs:read");
    const jobId = pathId(event, "jobId");
    const job = await issues.job(jobId);
    if (job?.workspaceId !== workspaceId) {
      throw new DomainError("not-found");
    }
    const tasks = await issues.tasks(jobId);
    const count = (state: JobTask["state"]) =>
      tasks.filter((task) => task.state === state).length;
    // Reported, not stored: the task stays open for a late render or a retry.
    const stale = now().getTime() - Date.parse(job.queuedAt) > STALE_MS;
    const unfinished = count("pending");
    return {
      jobId,
      total: tasks.length,
      pending: stale ? 0 : unfinished,
      done: count("done"),
      failed: count("failed") + (stale ? unfinished : 0),
    };
  };

  const root = "/api/workspaces/{workspaceId}";
  return {
    [`POST ${root}/classes/{classId}/issue`]: issue,
    [`GET ${root}/issue-jobs/{jobId}`]: status,
  };
}
