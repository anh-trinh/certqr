import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpHandler } from "../http/http-handler.ts";
import { router } from "../http/router.ts";
import { createLogger } from "../http/logger.ts";
import { eventFor, fakeContext } from "../http/test-events.ts";
import type { Membership, Role } from "../workspaces/domain/workspace.ts";
import { CONSENT_VERSION } from "./domain/issue.ts";
import type {
  ClassRepository,
  IssueQueue,
  IssueRepository,
  JobTask,
} from "./domain/repository.ts";
import type { Student } from "./domain/student.ts";
import { issueRoutes } from "./issue-routes.ts";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CLASS = "44444444-4444-4444-8444-444444444444";
const JOB = "77777777-7777-4777-8777-777777777777";
const ROUTE = "POST /api/workspaces/{workspaceId}/classes/{classId}/issue";
const STATUS = "GET /api/workspaces/{workspaceId}/issue-jobs/{jobId}";
const CONSENT = { consent: true, consentVersion: CONSENT_VERSION };

const student = (id: string, over: Partial<Student> = {}): Student => ({
  id,
  givenName: "Mai",
  familyName: "Tran",
  scratchUrl: "u",
  projectTitle: "Cat Game",
  status: "pending",
  confirmation: { by: "sub-kim", at: "2026-12-27T00:00:00.000Z" },
  ...over,
});

function setup(rows: Student[], role: Role = "issuer") {
  let students = rows;
  let queuedAt = "2026-12-27T01:00:00.000Z";
  let jobOfClass: string | undefined;
  const tasks = new Map<string, JobTask>();
  const sent: unknown[] = [];
  const consents: unknown[] = [];
  const assigned: unknown[] = [];

  const classes: Pick<ClassRepository, "find" | "listStudents"> = {
    find: (workspaceId, classId) =>
      Promise.resolve(
        workspaceId === WORKSPACE && classId === CLASS
          ? ({} as never)
          : undefined,
      ),
    listStudents: () => Promise.resolve(students),
  };
  const issues: IssueRepository = {
    startJob: (_workspaceId, _classId, job) => {
      consents.push(job);
      jobOfClass ??= job.jobId;
      return Promise.resolve(jobOfClass);
    },
    assign: (job, moved, certificateId) => {
      assigned.push(job.consent);
      students = students.map((s) =>
        s === moved ? { ...s, id: certificateId, jobId: job.id } : s,
      );
      tasks.set(certificateId, { certificateId, state: "pending" });
      return Promise.resolve();
    },
    tasks: () => Promise.resolve([...tasks.values()]),
    job: (jobId) =>
      Promise.resolve(
        jobId === JOB ? { workspaceId: WORKSPACE, queuedAt } : undefined,
      ),
  };
  const queue: IssueQueue = (messages) => {
    sent.push(...messages);
    return Promise.resolve();
  };

  const member: Membership = {
    workspaceId: WORKSPACE,
    sub: "sub-kim",
    email: "kim@example.test",
    role,
  };
  const logger = createLogger();
  const certificateIds = ["A".repeat(26), "B".repeat(26), "C".repeat(26)];
  const handler = httpHandler(
    router(
      issueRoutes({
        classes,
        issues,
        queue,
        memberships: {
          findMembership: (workspaceId) =>
            Promise.resolve(workspaceId === WORKSPACE ? member : undefined),
        },
        logger,
        newId: () => JOB,
        newCertificateId: () => certificateIds.shift() ?? "D".repeat(26),
        now: () => new Date("2026-12-27T01:00:00.000Z"),
      }),
    ),
    logger,
  );
  const issue = async (body: unknown = CONSENT, workspaceId = WORKSPACE) => {
    const response = await handler(
      eventFor(ROUTE, {
        sub: "sub-kim",
        pathParameters: { workspaceId, classId: CLASS },
        body: JSON.stringify(body),
      }),
      fakeContext,
    );
    return {
      status: response.statusCode,
      body: JSON.parse(response.body ?? "null") as unknown,
    };
  };
  const finish = (certificateId: string) =>
    tasks.set(certificateId, { certificateId, state: "done" });
  const status = async (jobId = JOB, workspaceId = WORKSPACE) => {
    const response = await handler(
      eventFor(STATUS, {
        sub: "sub-kim",
        pathParameters: { workspaceId, jobId },
      }),
      fakeContext,
    );
    return {
      status: response.statusCode,
      body: JSON.parse(response.body ?? "null") as unknown,
    };
  };
  const fail = (certificateId: string) =>
    tasks.set(certificateId, { certificateId, state: "failed" });
  const queuedSince = (at: string) => void (queuedAt = at);
  return {
    queuedSince,
    issue,
    status,
    finish,
    fail,
    sent,
    consents,
    assigned,
    students: () => students,
  };
}

beforeEach(() => {
  vi.stubEnv("POWERTOOLS_DEV", "true");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("issuing a class", () => {
  test("creates a job and queues one message per student", async () => {
    const { issue, sent, consents, students } = setup([
      student("s1"),
      student("s2"),
    ]);

    const response = await issue();

    expect(response).toEqual({ status: 201, body: { jobId: JOB, total: 2 } });
    expect(sent).toEqual([
      { jobId: JOB, certificateId: "A".repeat(26) },
      { jobId: JOB, certificateId: "B".repeat(26) },
    ]);
    expect(students().map((s) => s.id)).toEqual([
      "A".repeat(26),
      "B".repeat(26),
    ]);
    expect(consents).toEqual([
      {
        jobId: JOB,
        consentVersion: CONSENT_VERSION,
        by: "sub-kim",
        at: "2026-12-27T01:00:00.000Z",
      },
    ]);
  });

  test.each([
    ["no consent", {}],
    ["consent not ticked", { ...CONSENT, consent: false }],
    ["another text version", { ...CONSENT, consentVersion: "2000-01-01" }],
  ])("refuses %s and queues nothing", async (_case, body) => {
    const { issue, sent } = setup([student("s1")]);

    expect((await issue(body)).status).toBe(400);
    expect(sent).toEqual([]);
  });

  test("refuses a class with an unconfirmed row", async () => {
    const unconfirmed = student("s2");
    delete unconfirmed.confirmation;
    const { issue, sent } = setup([student("s1"), unconfirmed]);

    expect((await issue()).status).toBe(409);
    expect(sent).toEqual([]);
  });

  test("refuses a class with no students", async () => {
    const { issue } = setup([]);

    expect((await issue()).status).toBe(409);
  });

  test("a second request keeps the job and resends only unfinished work", async () => {
    const { issue, finish, sent } = setup([student("s1"), student("s2")]);
    await issue();
    finish("A".repeat(26));
    sent.length = 0;

    const response = await issue();

    expect(response.body).toEqual({ jobId: JOB, total: 2 });
    expect(sent).toEqual([{ jobId: JOB, certificateId: "B".repeat(26) }]);
  });

  test.each(["viewer", "editor"] as const)("refuses a %s", async (role) => {
    const { issue, sent } = setup([student("s1")], role);

    expect((await issue()).status).toBe(403);
    expect(sent).toEqual([]);
  });

  test("lets an owner issue", async () => {
    const { issue } = setup([student("s1")], "owner");

    expect((await issue()).status).toBe(201);
  });

  test("does not find a class from another workspace", async () => {
    const { issue, sent } = setup([student("s1")]);

    expect((await issue(CONSENT, OTHER)).status).toBe(404);
    expect(sent).toEqual([]);
  });
});

describe("reading a job", () => {
  test("counts the certificates by state", async () => {
    const { issue, status, finish, fail } = setup([
      student("s1"),
      student("s2"),
      student("s3"),
    ]);
    await issue();
    finish("A".repeat(26));
    fail("B".repeat(26));

    expect(await status()).toEqual({
      status: 200,
      body: { jobId: JOB, total: 3, pending: 1, done: 1, failed: 1 },
    });
  });

  test.each([
    ["a job that does not exist", CLASS, WORKSPACE],
    ["a job of another workspace", JOB, OTHER],
    ["an ID that is not a UUID", "x", WORKSPACE],
  ])("does not find %s", async (_case, jobId, workspaceId) => {
    const { status } = setup([student("s1")]);

    expect((await status(jobId, workspaceId)).status).toBe(404);
  });

  test("refuses a viewer", async () => {
    const { status } = setup([student("s1")], "viewer");

    expect((await status()).status).toBe(403);
  });
});

test.each([
  ["14 minutes", "2026-12-27T00:46:00.000Z", { pending: 1, failed: 0 }],
  ["16 minutes", "2026-12-27T00:44:00.000Z", { pending: 0, failed: 1 }],
])("counts a task still pending after %s", async (_, at, counts) => {
  const { issue, status, queuedSince } = setup([student("s1")]);
  await issue();
  queuedSince(at);

  expect((await status()).body).toMatchObject(counts);
});

test("records each issuer's consent with the students they add", async () => {
  const { issue, assigned } = setup([student("s1")]);
  await issue();

  expect(assigned).toEqual([
    {
      version: CONSENT_VERSION,
      by: "sub-kim",
      at: "2026-12-27T01:00:00.000Z",
    },
  ]);
});
