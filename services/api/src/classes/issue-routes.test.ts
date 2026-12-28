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
const DOWNLOADS = `${STATUS}/downloads`;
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
  let pdf: { queuedAt?: string; readyAt?: string; bytes?: number } = {};
  const claims: string[][] = [];
  let queueDown = false;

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
      pdf = {};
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
        jobId === JOB
          ? {
              workspaceId: WORKSPACE,
              classId: CLASS,
              queuedAt,
              ...(pdf.queuedAt && { pdfQueuedAt: pdf.queuedAt }),
              ...(pdf.readyAt && { pdfReadyAt: pdf.readyAt }),
              ...(pdf.bytes && { pdfBytes: pdf.bytes }),
            }
          : undefined,
      ),
    claimPdf: (_jobId, certificateIds, at) => {
      if (pdf.queuedAt) return Promise.resolve(false);
      pdf.queuedAt = at;
      claims.push(certificateIds);
      return Promise.resolve(true);
    },
    releasePdf: () => {
      pdf = {};
      return Promise.resolve();
    },
  };
  const queue: IssueQueue = (messages) => {
    if (queueDown) return Promise.reject(new Error("queue is down"));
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
        link: (fileKey, fileName) =>
          Promise.resolve(`https://signed.test/${fileKey}?as=${fileName}`),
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
  const finish = (certificateId: string) => {
    tasks.set(certificateId, { certificateId, state: "done", bytes: 2048 });
    students = students.map((s) =>
      s.id === certificateId ? { ...s, status: "issued" } : s,
    );
  };
  const status = async (
    jobId = JOB,
    workspaceId = WORKSPACE,
    route = STATUS,
  ) => {
    const response = await handler(
      eventFor(route, {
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
  const downloads = (workspaceId = WORKSPACE) =>
    status(JOB, workspaceId, DOWNLOADS);
  const pdfStored = () => {
    pdf.readyAt = "2026-12-27T01:00:00.000Z";
    pdf.bytes = 9000;
  };
  const pdfQueuedSince = (at: string) => void (pdf.queuedAt = at);
  const breakQueue = (down: boolean) => void (queueDown = down);
  return {
    downloads,
    pdfStored,
    pdfQueuedSince,
    breakQueue,
    claims,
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
      body: {
        jobId: JOB,
        total: 3,
        pending: 1,
        done: 1,
        failed: 1,
        pdf: "none",
      },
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

const A = "A".repeat(26);
const B = "B".repeat(26);

async function finishedClass(role: Role = "issuer") {
  const job = setup(
    [
      student("s1", { givenName: "Đức", familyName: "Nguyễn" }),
      student("s2", { givenName: "An", familyName: "Lê" }),
    ],
    role,
  );
  await job.issue();
  job.finish(A);
  job.finish(B);
  job.sent.length = 0;
  return job;
}

describe("the class PDF", () => {
  test("is queued once, in name order, however often progress is read", async () => {
    const { status, sent, claims } = await finishedClass();

    const answers = await Promise.all([status(), status()]);
    await status();

    expect(answers[0]?.body).toMatchObject({ done: 2, pdf: "waiting" });
    expect(sent).toEqual([{ jobId: JOB, classPdf: true }]);
    expect(claims).toEqual([[B, A]]);
  });

  test("is not queued while a certificate is unfinished", async () => {
    const { issue, status, finish, sent } = setup([
      student("s1"),
      student("s2"),
    ]);
    await issue();
    finish(A);
    sent.length = 0;

    expect((await status()).body).toMatchObject({ pdf: "none" });
    expect(sent).toEqual([]);
  });

  test("is queued by a later read when the first send fails", async () => {
    const { status, sent, breakQueue } = await finishedClass();

    breakQueue(true);
    expect((await status()).status).toBe(500);
    breakQueue(false);
    await status();

    expect(sent).toEqual([{ jobId: JOB, classPdf: true }]);
  });

  test("is ready once it is stored", async () => {
    const { status, pdfStored } = await finishedClass();
    await status();
    pdfStored();

    expect((await status()).body).toMatchObject({ pdf: "ready" });
  });

  test("counts as failed when nothing is stored in 15 minutes", async () => {
    const { status, pdfQueuedSince } = await finishedClass();
    await status();
    pdfQueuedSince("2026-12-27T00:44:00.000Z");

    expect((await status()).body).toMatchObject({ pdf: "failed" });
  });
});

describe("downloads", () => {
  test("gives 5-minute links named from the given name and initial", async () => {
    const { downloads, status, pdfStored } = await finishedClass();
    await status();
    pdfStored();
    const file = (key: string, fileName: string, bytes: number) => ({
      url: `https://signed.test/${key}?as=${fileName}`,
      fileName,
      bytes,
    });

    expect(await downloads()).toEqual({
      status: 200,
      body: {
        expiresAt: "2026-12-27T01:05:00.000Z",
        pdf: file(`classes/${JOB}/class.pdf`, "class-certificates.pdf", 9000),
        images: [
          file(`certs/${B}.png`, "An-L.png", 2048),
          file(`certs/${A}.png`, "Duc-N.png", 2048),
        ],
      },
    });
  });

  test("gives only the finished files", async () => {
    const { issue, downloads, finish } = setup([student("s1"), student("s2")]);
    await issue();
    finish(B);

    expect((await downloads()).body).toMatchObject({
      pdf: null,
      images: [{ url: expect.stringContaining(B) as string }],
    });
  });

  test.each(["viewer", "editor"] as const)("refuses a %s", async (role) => {
    const { downloads } = setup([student("s1")], role);

    expect((await downloads()).status).toBe(403);
  });

  test("lets an owner download", async () => {
    const { downloads } = await finishedClass("owner");

    expect((await downloads()).status).toBe(200);
  });

  test("does not find a job of another workspace", async () => {
    const { downloads } = await finishedClass();

    expect((await downloads(OTHER)).status).toBe(404);
  });
});
