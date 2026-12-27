import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpHandler } from "../http/http-handler.ts";
import { createLogger } from "../http/logger.ts";
import { router } from "../http/router.ts";
import { eventFor, fakeContext } from "../http/test-events.ts";
import { DomainError } from "../shared/domain/errors.ts";
import type { Membership, Role } from "../workspaces/domain/workspace.ts";
import type { ClassRecord } from "./domain/class.ts";
import type { ClassRepository } from "./domain/repository.ts";
import type { Student } from "./domain/student.ts";
import { classRoutes } from "./routes.ts";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TEMPLATE = "33333333-3333-4333-8333-333333333333";
const OTHER_TEMPLATE = "77777777-7777-4777-8777-777777777777";
const CLASS = "44444444-4444-4444-8444-444444444444";
const STUDENT = "55555555-5555-4555-8555-555555555555";
const ROOT = "/api/workspaces/{workspaceId}/classes";
const CREATED_AT = "2026-01-02T03:04:05.000Z";

const NEW_CLASS = {
  name: "Scratch Basics",
  teacherName: "Ms Kim",
  issueDate: "2026-03-14",
  templateId: TEMPLATE,
  templateVersion: 1,
};
const link = (n: number) => `https://scratch.mit.edu/projects/${String(n)}/`;
const ROWS = [
  {
    givenName: "Thắng",
    familyName: "Nguyễn Đức",
    scratchUrl: link(1),
    projectTitle: "Cat Game",
  },
  {
    givenName: "Mai",
    familyName: "Tran",
    scratchUrl: link(2),
    projectTitle: "Dog Maze",
  },
];

let logged: unknown[][];

beforeEach(() => {
  logged = [];
  vi.stubEnv("POWERTOOLS_DEV", "true");
  for (const level of ["info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function inMemory() {
  const classes: ClassRecord[] = [];
  const students = new Map<string, Student[]>();
  const repository: ClassRepository = {
    create: (record) => {
      classes.push(record);
      return Promise.resolve();
    },
    find: (workspaceId, classId) =>
      Promise.resolve(
        classes.find((c) => c.workspaceId === workspaceId && c.id === classId),
      ),
    list: (workspaceId) =>
      Promise.resolve(classes.filter((c) => c.workspaceId === workspaceId)),
    listStudents: (classId) =>
      Promise.resolve(
        (students.get(classId) ?? []).filter((s) => s.status !== "removed"),
      ),
    addStudents: (classId, added) => {
      students.set(classId, [...(students.get(classId) ?? []), ...added]);
      return Promise.resolve();
    },
    updateStudent: (classId, studentId, row) => {
      const all = students.get(classId) ?? [];
      const at = all.findIndex((s) => s.id === studentId);
      if (at < 0 || all[at]?.status === "removed") {
        return Promise.reject(new DomainError("not-found"));
      }
      if (all[at]?.status !== "pending") {
        return Promise.reject(new DomainError("conflict"));
      }
      students.set(
        classId,
        all.map((s, i) => {
          if (i !== at) return s;
          const { confirmation, ...rest } = s;
          const same =
            s.scratchUrl === row.scratchUrl &&
            s.projectTitle === row.projectTitle;
          return { ...rest, ...row, ...(same && { confirmation }) };
        }),
      );
      return Promise.resolve();
    },
    confirmStudent: (classId, studentId, seen, confirmation) => {
      const all = students.get(classId) ?? [];
      const found = all.find((s) => s.id === studentId);
      if (!found) return Promise.reject(new DomainError("not-found"));
      if (
        found.status !== "pending" ||
        found.scratchUrl !== seen.scratchUrl ||
        found.projectTitle !== seen.projectTitle
      ) {
        return Promise.reject(new DomainError("conflict"));
      }
      students.set(
        classId,
        all.map((s) => (s === found ? { ...s, confirmation } : s)),
      );
      return Promise.resolve();
    },
    unconfirmStudent: (classId, studentId) => {
      students.set(
        classId,
        (students.get(classId) ?? []).map((s) => {
          if (s.id !== studentId) return s;
          const rest = { ...s };
          delete rest.confirmation;
          return rest;
        }),
      );
      return Promise.resolve();
    },
    removeStudent: (classId, studentId) => {
      const all = students.get(classId) ?? [];
      const found = all.find((s) => s.id === studentId);
      if (!found || found.status === "removed") {
        return Promise.reject(new DomainError("not-found"));
      }
      if (found.status !== "pending") {
        return Promise.reject(new DomainError("conflict"));
      }
      students.set(
        classId,
        all.map((s) =>
          s.id === studentId
            ? {
                ...s,
                givenName: "",
                familyName: "",
                scratchUrl: "",
                projectTitle: "",
                status: "removed",
              }
            : s,
        ),
      );
      return Promise.resolve();
    },
  };
  return { repository, classes, students };
}

function setup(role: Role = "issuer") {
  const store = inMemory();
  const logger = createLogger();
  const member: Membership = {
    workspaceId: WORKSPACE,
    sub: "sub-kim",
    email: "kim@example.test",
    role,
  };
  const ids = [CLASS, STUDENT, "66666666-6666-4666-8666-666666666666"];
  const routes = classRoutes({
    classes: store.repository,
    templates: {
      // Two templates, one in each workspace, so a mix-up is told apart.
      find: (workspaceId, templateId, version) =>
        Promise.resolve(
          version === 1 &&
            ((workspaceId === WORKSPACE && templateId === TEMPLATE) ||
              (workspaceId === OTHER && templateId === OTHER_TEMPLATE))
            ? ({} as never)
            : undefined,
        ),
    },
    memberships: {
      findMembership: (workspaceId, sub) =>
        Promise.resolve(
          workspaceId === WORKSPACE && sub === member.sub ? member : undefined,
        ),
    },
    logger,
    newId: () => ids.shift() ?? CLASS,
    now: () => new Date(CREATED_AT),
  });
  const handler = httpHandler(router(routes), logger);

  async function call(
    routeKey: string,
    {
      workspaceId = WORKSPACE,
      classId = CLASS,
      studentId = STUDENT,
      input = {} as unknown,
    } = {},
  ) {
    const result = await handler(
      eventFor(routeKey, {
        sub: "sub-kim",
        body: JSON.stringify(input),
        pathParameters: { workspaceId, classId, studentId },
      }),
      fakeContext,
    );
    if (typeof result === "string") throw new Error("expected an object");
    return {
      status: result.statusCode,
      body: JSON.parse(result.body ?? "null") as unknown,
    };
  }
  return { ...store, call };
}

const CREATE = `POST ${ROOT}`;
const READ = `GET ${ROOT}/{classId}`;
const LIST = `GET ${ROOT}`;
const STUDENTS = `${ROOT}/{classId}/students`;
const ADD = `POST ${STUDENTS}`;
const LIST_STUDENTS = `GET ${STUDENTS}`;
const EDIT = `PATCH ${STUDENTS}/{studentId}`;
const REMOVE = `DELETE ${STUDENTS}/{studentId}`;

describe("classes", () => {
  test("an issuer creates a class and then reads it back", async () => {
    const { call } = setup();

    const created = await call(CREATE, { input: NEW_CLASS });
    const read = await call(READ);

    expect(created).toEqual({ status: 201, body: { id: CLASS } });
    expect(read).toEqual({ status: 200, body: { id: CLASS, ...NEW_CLASS } });
  });

  test("refuses a template version that the workspace does not have", async () => {
    const { call, classes } = setup();

    const result = await call(CREATE, {
      input: { ...NEW_CLASS, templateVersion: 9 },
    });

    expect(result.status).toBe(400);
    expect(classes).toHaveLength(0);
  });

  test.each(["editor", "viewer"] as const)(
    "a %s cannot create",
    async (role) => {
      const { call, classes } = setup(role);

      expect((await call(CREATE, { input: NEW_CLASS })).status).toBe(403);
      expect(classes).toHaveLength(0);
    },
  );

  test("a viewer can list classes", async () => {
    const { call, classes } = setup("viewer");
    classes.push({
      ...NEW_CLASS,
      id: CLASS,
      workspaceId: WORKSPACE,
      createdAt: CREATED_AT,
    });

    const result = await call(LIST);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ items: [{ id: CLASS, ...NEW_CLASS }] });
  });

  test("refuses a template that belongs to another workspace", async () => {
    const { call, classes } = setup();

    const result = await call(CREATE, {
      input: { ...NEW_CLASS, templateId: OTHER_TEMPLATE },
    });

    expect(result.status).toBe(400);
    expect(classes).toHaveLength(0);
  });

  test("a class of another workspace is not found", async () => {
    const { call, classes } = setup();
    classes.push({
      ...NEW_CLASS,
      id: CLASS,
      workspaceId: OTHER,
      createdAt: CREATED_AT,
    });

    expect((await call(READ)).status).toBe(404);
    expect((await call(LIST_STUDENTS)).status).toBe(404);
  });

  test("a class ID that is not a UUID is not found", async () => {
    const { call } = setup();
    expect((await call(READ, { classId: "../x" })).status).toBe(404);
  });
});

describe("students", () => {
  async function withClass(role: Role = "issuer") {
    const context = setup(role);
    context.classes.push({
      ...NEW_CLASS,
      id: CLASS,
      workspaceId: WORKSPACE,
      createdAt: CREATED_AT,
    });
    return context;
  }

  test("saves pasted rows and lists them with their IDs", async () => {
    const { call } = await withClass();

    const added = await call(ADD, { input: { rows: ROWS } });
    const listed = await call(LIST_STUDENTS);

    expect(added).toEqual({ status: 201, body: { added: 2 } });
    expect(listed.body).toEqual({
      items: [
        { id: CLASS, ...ROWS[0] },
        { id: STUDENT, ...ROWS[1] },
      ],
    });
  });

  test("refuses rows that break the paste rules, even from a client that skipped them", async () => {
    const { call, students } = await withClass();

    const result = await call(ADD, {
      input: { rows: [{ ...ROWS[0], scratchUrl: "https://example.test/x" }] },
    });

    expect(result.status).toBe(400);
    expect(students.size).toBe(0);
  });

  test("refuses a column beyond the three", async () => {
    const { call } = await withClass();
    const result = await call(ADD, {
      input: { rows: [{ ...ROWS[0], dateOfBirth: "2015-01-01" }] },
    });
    expect(result.status).toBe(400);
  });

  test.each(["editor", "viewer"] as const)(
    "a %s can neither see nor change names",
    async (role) => {
      const { call } = await withClass(role);

      expect((await call(LIST_STUDENTS)).status).toBe(403);
      expect((await call(ADD, { input: { rows: ROWS } })).status).toBe(403);
      expect((await call(EDIT, { input: ROWS[0] })).status).toBe(403);
      expect((await call(REMOVE)).status).toBe(403);
    },
  );

  test("edits a student", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });

    const edited = await call(EDIT, {
      studentId: CLASS,
      input: { ...ROWS[0], givenName: "Thắng B" },
    });

    expect(edited.status).toBe(200);
    expect((await call(LIST_STUDENTS)).body).toMatchObject({
      items: [{ givenName: "Thắng B" }, { givenName: "Mai" }],
    });
  });

  test("removes a student and answers 204", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });

    const removed = await call(REMOVE, { studentId: CLASS });

    expect(removed.status).toBe(204);
    expect((await call(LIST_STUDENTS)).body).toMatchObject({
      items: [{ givenName: "Mai" }],
    });
  });

  test("refuses the same project twice in one paste", async () => {
    const { call, students } = await withClass();

    const result = await call(ADD, {
      input: {
        rows: [ROWS[0], { ...ROWS[1], scratchUrl: ROWS[0]?.scratchUrl }],
      },
    });

    expect(result.status).toBe(400);
    expect(students.size).toBe(0);
  });

  test.each([
    ["add", ADD, { rows: ROWS }],
    ["edit", EDIT, ROWS[0]],
    ["remove", REMOVE, undefined],
  ])(
    "%s on a class of another workspace is not found",
    async (_n, route, input) => {
      const { call, classes, students } = setup();
      classes.push({
        ...NEW_CLASS,
        id: CLASS,
        workspaceId: OTHER,
        createdAt: CREATED_AT,
      });

      const result = await call(route, { input });

      expect(result.status).toBe(404);
      expect(students.size).toBe(0);
    },
  );

  test("keeps a student's own project when other fields change", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });

    const same = await call(EDIT, {
      studentId: CLASS,
      input: { ...ROWS[0], familyName: "Nguyễn" },
    });
    const taken = await call(EDIT, {
      studentId: CLASS,
      input: { ...ROWS[0], scratchUrl: ROWS[1]?.scratchUrl },
    });

    expect(same.status).toBe(200);
    expect(taken.status).toBe(400);
  });

  test("an issued student cannot be edited or removed", async () => {
    const { call, students } = await withClass();
    students.set(CLASS, [{ id: STUDENT, ...ROWS[0]!, status: "issued" }]);

    expect((await call(EDIT, { input: ROWS[0] })).status).toBe(409);
    expect((await call(REMOVE)).status).toBe(409);
  });

  test("an unknown or removed student is not found", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });
    await call(REMOVE, { studentId: CLASS });

    expect(
      (await call(EDIT, { studentId: CLASS, input: ROWS[0] })).status,
    ).toBe(404);
    expect((await call(REMOVE, { studentId: CLASS })).status).toBe(404);
    expect(
      (await call(EDIT, { studentId: "../x", input: ROWS[0] })).status,
    ).toBe(404);
  });

  const CONFIRM = `PUT ${STUDENTS}/{studentId}/confirmation`;
  const UNCONFIRM = `DELETE ${STUDENTS}/{studentId}/confirmation`;
  const SEEN = { scratchUrl: link(1), projectTitle: "Cat Game" };
  const first = { studentId: CLASS, input: SEEN };

  test("records who confirmed a project and when, until it is taken back", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });

    expect((await call(CONFIRM, first)).status).toBe(204);
    expect((await call(LIST_STUDENTS)).body).toMatchObject({
      items: [{ confirmation: { by: "sub-kim", at: CREATED_AT } }, {}],
    });

    expect((await call(UNCONFIRM, { studentId: CLASS })).status).toBe(204);
    expect(JSON.stringify((await call(LIST_STUDENTS)).body)).not.toContain(
      "confirmation",
    );
  });

  test.each([
    ["link", { scratchUrl: link(3) }],
    ["title", { projectTitle: "Cat Game 2" }],
  ])("a new %s needs a new confirmation", async (_name, change) => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });
    await call(CONFIRM, first);

    await call(EDIT, { studentId: CLASS, input: { ...ROWS[0], ...change } });

    expect(JSON.stringify((await call(LIST_STUDENTS)).body)).not.toContain(
      "confirmation",
    );
  });

  test("refuses to confirm a link that is no longer the student's", async () => {
    const { call } = await withClass();
    await call(ADD, { input: { rows: ROWS } });

    const result = await call(CONFIRM, {
      studentId: CLASS,
      input: { ...SEEN, scratchUrl: link(9) },
    });

    expect(result.status).toBe(409);
  });

  test.each([{}, { ...SEEN, by: "someone-else" }, { ...SEEN, scratchUrl: 1 }])(
    "refuses a confirmation body of %j",
    async (input) => {
      const { call } = await withClass();
      await call(ADD, { input: { rows: ROWS } });

      expect((await call(CONFIRM, { studentId: CLASS, input })).status).toBe(
        400,
      );
    },
  );

  test.each(["editor", "viewer"] as const)(
    "a %s cannot confirm or take back",
    async (role) => {
      const { call } = await withClass(role);

      expect((await call(CONFIRM, first)).status).toBe(403);
      expect((await call(UNCONFIRM, { studentId: CLASS })).status).toBe(403);
    },
  );

  test("cannot confirm in a class of another workspace", async () => {
    const { call, classes } = setup();
    classes.push({
      ...NEW_CLASS,
      id: CLASS,
      workspaceId: OTHER,
      createdAt: CREATED_AT,
    });

    expect((await call(CONFIRM, first)).status).toBe(404);
    expect((await call(UNCONFIRM, { studentId: CLASS })).status).toBe(404);
  });

  test("logs counts and IDs but never a name, a link or a title", async () => {
    const { call } = await withClass();

    await call(ADD, { input: { rows: ROWS } });
    await call(EDIT, {
      studentId: CLASS,
      input: { ...ROWS[0], givenName: "Thắng B" },
    });
    await call(REMOVE, { studentId: STUDENT });
    await call(ADD, { input: { rows: [{ ...ROWS[0], scratchUrl: "bad" }] } });

    const text = JSON.stringify(logged);
    expect(text).toContain("students_added");
    for (const secret of [
      "Thắng",
      "Nguyễn",
      "Mai",
      "Tran",
      "scratch.mit.edu",
      "Cat Game",
      "Dog Maze",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
