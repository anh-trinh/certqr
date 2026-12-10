import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpHandler } from "../http/http-handler.ts";
import { createLogger } from "../http/logger.ts";
import { router } from "../http/router.ts";
import { eventFor, fakeContext } from "../http/test-events.ts";
import type {
  InviteRepository,
  WorkspaceRepository,
} from "./domain/repository.ts";
import type { Membership, Workspace } from "./domain/workspace.ts";
import { workspaceRoutes } from "./routes.ts";

const WORKSPACE_A = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_B = "22222222-2222-4222-8222-222222222222";
const NEW_ID = "33333333-3333-4333-8333-333333333333";
const CREATED_AT = "2026-01-02T03:04:05.000Z";

const workspace = (id: string, name: string): Workspace => ({
  id,
  name,
  createdAt: CREATED_AT,
});
const owner = (workspaceId: string, who: string): Membership => ({
  workspaceId,
  sub: `sub-${who}`,
  email: `${who}@example.test`,
  role: "owner",
});

let warnings: string[];

beforeEach(() => {
  vi.stubEnv("POWERTOOLS_DEV", "true");
  warnings = [];
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation((line: string) => {
    warnings.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function inMemory() {
  const workspaces = [
    workspace(WORKSPACE_A, "Club A"),
    workspace(WORKSPACE_B, "Club B"),
  ];
  const members = [owner(WORKSPACE_A, "alice"), owner(WORKSPACE_B, "bob")];
  return {
    create: vi.fn((added: Workspace, first: Membership) => {
      workspaces.push(added);
      members.push(first);
      return Promise.resolve();
    }),
    findMembership: vi.fn((workspaceId: string, sub: string) =>
      Promise.resolve(
        members.find((m) => m.workspaceId === workspaceId && m.sub === sub),
      ),
    ),
    findWorkspace: vi.fn((id: string) =>
      Promise.resolve(workspaces.find((w) => w.id === id)),
    ),
    listMembershipsOf: vi.fn((sub: string) =>
      Promise.resolve(members.filter((m) => m.sub === sub)),
    ),
    listMembers: vi.fn((workspaceId: string) =>
      Promise.resolve(members.filter((m) => m.workspaceId === workspaceId)),
    ),
  } satisfies WorkspaceRepository;
}

function noInvites() {
  return {
    create: vi.fn(),
    find: vi.fn(),
    listPending: vi.fn(),
    revoke: vi.fn(),
    accept: vi.fn(),
  } satisfies InviteRepository;
}

function setup() {
  const repository = inMemory();
  const invites = noInvites();
  const logger = createLogger();
  const routes = workspaceRoutes({
    repository,
    invites,
    me: () =>
      Promise.resolve({
        sub: "sub-alice",
        email: "alice@example.test",
        emailVerified: true,
      }),
    logger,
    newId: () => NEW_ID,
    newToken: () => "unused",
    now: () => new Date(CREATED_AT),
    appUrl: "https://app.example.test",
  });
  const handler = httpHandler(router(routes), logger);

  async function call(
    routeKey: string,
    { sub = "sub-alice", workspaceId = "", body = "" } = {},
  ) {
    const event = eventFor(routeKey, {
      sub,
      body,
      pathParameters: { workspaceId },
    });
    const result = await handler(event, fakeContext);
    if (typeof result === "string") throw new Error("expected an object");
    return {
      status: result.statusCode,
      body: JSON.parse(result.body ?? "null") as unknown,
    };
  }

  return { repository, invites, routes, call };
}

const WORKSPACE_ROUTES = [
  "GET /api/workspaces/{workspaceId}",
  "GET /api/workspaces/{workspaceId}/members",
  "POST /api/workspaces/{workspaceId}/invites",
  "GET /api/workspaces/{workspaceId}/invites",
  "DELETE /api/workspaces/{workspaceId}/invites/{inviteId}",
];

describe("another tenant", () => {
  test("is checked on every route that names a workspace", () => {
    const { routes } = setup();

    expect(
      Object.keys(routes).filter((key) => key.includes("{workspaceId}")),
    ).toEqual(WORKSPACE_ROUTES);
  });

  test.each(WORKSPACE_ROUTES)(
    "%s answers 404, reads nothing of it and logs one denial",
    async (routeKey) => {
      const { repository, invites, call } = setup();

      const { status, body } = await call(routeKey, {
        workspaceId: WORKSPACE_B,
      });

      expect(status).toBe(404);
      expect(JSON.stringify(body)).not.toMatch(/Club B|bob/);
      expect(repository.findWorkspace).not.toHaveBeenCalled();
      expect(repository.listMembers).not.toHaveBeenCalled();
      for (const unused of Object.values(invites)) {
        expect(unused).not.toHaveBeenCalled();
      }
      expect(warnings).toHaveLength(1);
      expect(JSON.parse(warnings[0] ?? "")).toMatchObject({
        message: "access_denied",
        sub: "sub-alice",
        target: WORKSPACE_B,
      });
    },
  );

  test("never appears in the list of my workspaces", async () => {
    const { call } = setup();

    await expect(call("GET /api/workspaces")).resolves.toEqual({
      status: 200,
      body: { items: [{ id: WORKSPACE_A, name: "Club A", role: "owner" }] },
    });
  });

  test("cannot be given a workspace by the request body", async () => {
    const { repository, call } = setup();

    const { status } = await call("POST /api/workspaces", {
      body: JSON.stringify({ name: "Gift", sub: "sub-bob" }),
    });

    expect(status).toBe(400);
    expect(repository.create).not.toHaveBeenCalled();
  });
});

describe("create", () => {
  test("answers 201 and makes the caller the owner", async () => {
    const { repository, call } = setup();

    const result = await call("POST /api/workspaces", {
      body: JSON.stringify({ name: "Robot Club" }),
    });

    expect(result).toEqual({ status: 201, body: { id: NEW_ID } });
    expect(repository.create).toHaveBeenCalledWith(
      workspace(NEW_ID, "Robot Club"),
      {
        workspaceId: NEW_ID,
        sub: "sub-alice",
        email: "alice@example.test",
        role: "owner",
      },
    );
  });

  test("answers 400 for a body that is not JSON", async () => {
    const { call } = setup();

    const { status } = await call("POST /api/workspaces", { body: "{" });

    expect(status).toBe(400);
  });
});

describe("read", () => {
  test("returns the workspace and my role", async () => {
    const { call } = setup();

    await expect(
      call("GET /api/workspaces/{workspaceId}", { workspaceId: WORKSPACE_A }),
    ).resolves.toEqual({
      status: 200,
      body: { ...workspace(WORKSPACE_A, "Club A"), role: "owner" },
    });
  });

  test("returns the members without internal keys", async () => {
    const { call } = setup();

    await expect(
      call("GET /api/workspaces/{workspaceId}/members", {
        workspaceId: WORKSPACE_A,
      }),
    ).resolves.toEqual({
      status: 200,
      body: {
        items: [
          { sub: "sub-alice", email: "alice@example.test", role: "owner" },
        ],
      },
    });
  });

  test("answers 404 when the membership outlives its workspace", async () => {
    const { repository, call } = setup();
    repository.findWorkspace.mockResolvedValue(undefined);

    const one = await call("GET /api/workspaces/{workspaceId}", {
      workspaceId: WORKSPACE_A,
    });
    const list = await call("GET /api/workspaces");

    expect(one.status).toBe(404);
    expect(list.body).toEqual({ items: [] });
  });
});
