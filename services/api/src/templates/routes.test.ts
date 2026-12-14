import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpHandler } from "../http/http-handler.ts";
import { createLogger } from "../http/logger.ts";
import { router } from "../http/router.ts";
import { eventFor, fakeContext } from "../http/test-events.ts";
import type { Membership, Role } from "../workspaces/domain/workspace.ts";
import type { TemplateRepository } from "./domain/repository.ts";
import { hashOf, type TemplateVersion } from "./domain/template.ts";
import { templateRoutes } from "./routes.ts";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TEMPLATE = "33333333-3333-4333-8333-333333333333";
const CREATED_AT = "2026-01-02T03:04:05.000Z";

const ROOT = "/api/workspaces/{workspaceId}/templates";
const CREATE = `POST ${ROOT}`;
const ADD = `POST ${ROOT}/{templateId}/versions`;
const LIST = `GET ${ROOT}`;
const READ = `GET ${ROOT}/{templateId}/versions/{version}`;
const CHECK = `POST ${ROOT}/check`;
// What a save keeps of the default body.
const HEAD = '<!doctype html>\n<meta charset="utf-8" />\n';
const STORED = `${HEAD}<p>{{student_name}}</p>`;

beforeEach(() => {
  vi.stubEnv("POWERTOOLS_DEV", "true");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// Append only, like the real one.
function inMemory() {
  const saved: (TemplateVersion & { html: string })[] = [];
  const of = (workspaceId: string, templateId?: string) =>
    saved.filter(
      (row) =>
        row.workspaceId === workspaceId &&
        (templateId === undefined || row.templateId === templateId),
    );
  return {
    save: vi.fn<TemplateRepository["save"]>((draft, html, version) => {
      const row = { ...draft, version, hash: hashOf(html) };
      saved.push({ ...row, html });
      return Promise.resolve(row);
    }),
    list: vi.fn<TemplateRepository["list"]>((workspaceId, templateId) =>
      Promise.resolve(
        of(workspaceId, templateId).map((row) => {
          const { workspaceId, templateId, version, name, hash, createdAt } =
            row;
          return { workspaceId, templateId, version, name, hash, createdAt };
        }),
      ),
    ),
    find: vi.fn<TemplateRepository["find"]>(
      (workspaceId, templateId, version) =>
        Promise.resolve(
          of(workspaceId, templateId).find((row) => row.version === version),
        ),
    ),
  };
}

function setup(role: Role = "editor") {
  const templates = inMemory();
  const logger = createLogger();
  const member: Membership = {
    workspaceId: WORKSPACE,
    sub: "sub-kim",
    email: "kim@example.test",
    role,
  };
  const routes = templateRoutes({
    templates,
    memberships: {
      findMembership: (workspaceId, sub) =>
        Promise.resolve(
          workspaceId === WORKSPACE && sub === member.sub ? member : undefined,
        ),
    },
    logger,
    newId: () => TEMPLATE,
    now: () => new Date(CREATED_AT),
  });
  const handler = httpHandler(router(routes), logger);

  async function call(
    routeKey: string,
    {
      workspaceId = WORKSPACE,
      templateId = TEMPLATE,
      version = "1",
      input = { name: "Space", html: "<p>{{student_name}}</p>" } as unknown,
    } = {},
  ) {
    const event = eventFor(routeKey, {
      sub: "sub-kim",
      body: JSON.stringify(input),
      pathParameters: { workspaceId, templateId, version },
    });
    const result = await handler(event, fakeContext);
    if (typeof result === "string") throw new Error("expected an object");
    return {
      status: result.statusCode,
      body: JSON.parse(result.body ?? "null") as unknown,
    };
  }

  return { templates, routes, call };
}

test("has no route that changes or removes a version", () => {
  expect(Object.keys(setup().routes)).toEqual([
    "GET /api/library",
    CREATE,
    ADD,
    LIST,
    READ,
    CHECK,
  ]);
});

test("a second save creates v2 and leaves v1 unchanged", async () => {
  const { call } = setup();

  const first = await call(CREATE);
  const before = await call(READ);
  const second = await call(ADD, {
    input: { name: "Space 2", html: "<p>new</p>" },
  });

  expect(first).toEqual({ status: 201, body: { id: TEMPLATE, version: 1 } });
  expect(second).toEqual({ status: 201, body: { id: TEMPLATE, version: 2 } });
  await expect(call(READ)).resolves.toEqual(before);
  expect(before.body).toEqual({
    id: TEMPLATE,
    version: 1,
    name: "Space",
    createdAt: CREATED_AT,
    hash: hashOf(STORED),
    html: STORED,
    fields: ["student_name"],
  });
  await expect(call(LIST)).resolves.toEqual({
    status: 200,
    body: {
      items: [
        {
          id: TEMPLATE,
          name: "Space 2",
          versions: [
            {
              version: 1,
              hash: hashOf(STORED),
              createdAt: CREATED_AT,
            },
            {
              version: 2,
              hash: hashOf(`${HEAD}<p>new</p>`),
              createdAt: CREATED_AT,
            },
          ],
        },
      ],
    },
  });
});

describe.each([
  ["owner", 201],
  ["editor", 201],
  ["issuer", 403],
  ["viewer", 403],
] as const)("the %s", (role, expected) => {
  test(`gets ${String(expected)} on a new template and may list`, async () => {
    const { templates, call } = setup(role);

    await expect(call(CREATE)).resolves.toMatchObject({ status: expected });
    await expect(call(LIST)).resolves.toMatchObject({ status: 200 });
    expect(templates.save).toHaveBeenCalledTimes(expected === 201 ? 1 : 0);
  });

  test(`is held to the same rule for a new version`, async () => {
    const { templates, call } = setup(role);

    const { status } = await call(ADD);

    // An author gets past the policy and finds no template yet.
    expect(status).toBe(expected === 201 ? 404 : 403);
    expect(templates.save).not.toHaveBeenCalled();
  });
});

test.each([CREATE, ADD, LIST, READ, CHECK])(
  "%s answers 404 to another tenant and touches nothing",
  async (routeKey) => {
    const { templates, call } = setup("owner");

    const { status } = await call(routeKey, { workspaceId: OTHER });

    expect(status).toBe(404);
    for (const used of Object.values(templates)) {
      expect(used).not.toHaveBeenCalled();
    }
  },
);

test.each([
  ["templateId", { templateId: "t1#V#" }],
  ["version", { version: "0" }],
  ["version", { version: "1x" }],
])("answers 404 to a malformed %s without reading", async (_, parameters) => {
  const { templates, call } = setup();

  const { status } = await call(READ, parameters);

  expect(status).toBe(404);
  expect(templates.find).not.toHaveBeenCalled();
});

test("answers 404 to a new version under a malformed templateId", async () => {
  const { templates, call } = setup();

  const { status } = await call(ADD, { templateId: "x" });

  expect(status).toBe(404);
  expect(templates.list).not.toHaveBeenCalled();
});

test("saves the sanitised HTML, not what was pasted", async () => {
  const { templates, call } = setup();

  await call(CREATE, {
    input: { name: "Space", html: '<p onclick="go()">Hi</p><script></script>' },
  });

  expect(templates.save.mock.calls[0]![1]).toBe(`${HEAD}<p>Hi</p>`);
});

test("checks HTML and saves nothing", async () => {
  const { templates, call } = setup();

  const result = await call(CHECK, {
    input: { html: "<p data-fit>{{student_name}}</p><script></script>" },
  });

  expect(result).toEqual({
    status: 200,
    body: {
      html: `${HEAD}<p data-fit>{{student_name}}</p>`,
      findings: [
        { code: "removed-content", fix: "accept-removal", detail: "script" },
        { code: "missing-a4", fix: "add-a4-page" },
        { code: "missing-qr-code", fix: "add-qr-bottom-right" },
      ],
    },
  });
  expect(templates.save).not.toHaveBeenCalled();
});

test.each([
  ["owner", 200],
  ["editor", 200],
  ["issuer", 403],
  ["viewer", 403],
] as const)("answers the %s %i on a check", async (role, expected) => {
  const { call } = setup(role);

  await expect(
    call(CHECK, { input: { html: "<p></p>" } }),
  ).resolves.toMatchObject({ status: expected });
});

test.each([
  ["no HTML", {}, 400],
  ["an extra property", { html: "<p></p>", name: "n" }, 400],
  ["HTML over 300 KB", { html: "a".repeat(300 * 1024 + 1) }, 413],
])("refuses a check with %s", async (_, input, expected) => {
  const { call } = setup();

  await expect(call(CHECK, { input })).resolves.toMatchObject({
    status: expected,
  });
});

test("lists the library for any signed-in user", async () => {
  const { templates, call } = setup("viewer");

  await expect(
    call("GET /api/library", { workspaceId: OTHER }),
  ).resolves.toEqual({
    status: 200,
    body: {
      items: [
        { id: "space", name: "Space explorer" },
        { id: "jungle", name: "Jungle trail" },
        { id: "pixel", name: "Pixel quest" },
      ],
    },
  });
  expect(templates.list).not.toHaveBeenCalled();
});

test("answers 404 to an unknown version", async () => {
  const { call } = setup();

  await expect(call(READ, { version: "7" })).resolves.toMatchObject({
    status: 404,
  });
});

test("answers 413 to HTML over 300 KB and saves nothing", async () => {
  const { templates, call } = setup();

  const { status } = await call(CREATE, {
    input: { name: "Big", html: "a".repeat(300 * 1024 + 1) },
  });

  expect(status).toBe(413);
  expect(templates.save).not.toHaveBeenCalled();
});
