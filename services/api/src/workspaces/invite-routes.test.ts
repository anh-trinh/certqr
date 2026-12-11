import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { httpHandler } from "../http/http-handler.ts";
import { createLogger } from "../http/logger.ts";
import { router } from "../http/router.ts";
import { eventFor, fakeContext } from "../http/test-events.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { hashToken, type Invite, type StoredInvite } from "./domain/invite.ts";
import type {
  InviteRepository,
  WorkspaceRepository,
} from "./domain/repository.ts";
import type { Membership, Role } from "./domain/workspace.ts";
import { workspaceRoutes } from "./routes.ts";

const WORKSPACE_A = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_B = "22222222-2222-4222-8222-222222222222";
const TOKEN = "fake-invite-token-0123456789";
const NOW = new Date("2026-01-02T03:04:05.000Z");
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const EXPIRES = NOW.getTime() / 1000 + WEEK_SECONDS;
const APP_URL = "https://app.example.test";

const INVITES = "/api/workspaces/{workspaceId}/invites";
const CREATE = `POST ${INVITES}`;
const LIST = `GET ${INVITES}`;
const REVOKE = `DELETE ${INVITES}/{inviteId}`;
const ACCEPT = "POST /api/invites/accept";

const REFUSAL = {
  status: 404,
  body: {
    error: {
      code: "not_found",
      message: "Not found.",
      correlationId: "req-abc",
    },
  },
};

let lines: string[];

beforeEach(() => {
  vi.stubEnv("POWERTOOLS_DEV", "true");
  lines = [];
  const keep = (line: string) => {
    lines.push(line);
  };
  vi.spyOn(console, "info").mockImplementation(keep);
  vi.spyOn(console, "warn").mockImplementation(keep);
  vi.spyOn(console, "error").mockImplementation(keep);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const member = (workspaceId: string, who: string, role: Role): Membership => ({
  workspaceId,
  sub: `sub-${who}`,
  email: `${who}@example.test`,
  role,
});

function setup() {
  const members = [
    member(WORKSPACE_A, "alice", "owner"),
    member(WORKSPACE_A, "ed", "editor"),
    member(WORKSPACE_A, "ivy", "issuer"),
    member(WORKSPACE_A, "vic", "viewer"),
    member(WORKSPACE_B, "bob", "owner"),
  ];
  const stored = new Map<string, StoredInvite>();
  const people = new Map(
    ["alice", "ivy", "kim", "lee"].map((who) => [
      `sub-${who}`,
      { email: `${who}@example.test`, emailVerified: true },
    ]),
  );
  let now = NOW;

  const invites = {
    create: vi.fn((invite: Invite) => {
      stored.set(invite.id, { ...invite, pending: true });
      return Promise.resolve();
    }),
    find: vi.fn((id: string) => Promise.resolve(stored.get(id))),
    listPending: vi.fn((workspaceId: string, nowSeconds: number) =>
      Promise.resolve(
        [...stored.values()].filter(
          (invite) =>
            invite.workspaceId === workspaceId &&
            invite.pending &&
            invite.expiresAt > nowSeconds,
        ),
      ),
    ),
    revoke: vi.fn((workspaceId: string, id: string) => {
      const invite = stored.get(id);
      if (invite?.workspaceId !== workspaceId || !invite.pending) {
        return Promise.reject(new DomainError("not-found"));
      }
      stored.set(id, { ...invite, pending: false });
      return Promise.resolve();
    }),
    accept: vi.fn((invite: Invite, added: Membership) => {
      const taken = members.some(
        (m) => m.workspaceId === added.workspaceId && m.sub === added.sub,
      );
      if (taken) return Promise.reject(new DomainError("not-found"));
      members.push(added);
      stored.set(invite.id, { ...invite, pending: false });
      return Promise.resolve();
    }),
  } satisfies InviteRepository;

  const repository = {
    findMembership: (workspaceId: string, sub: string) =>
      Promise.resolve(
        members.find((m) => m.workspaceId === workspaceId && m.sub === sub),
      ),
  } as WorkspaceRepository;

  const logger = createLogger();
  const handler = httpHandler(
    router(
      workspaceRoutes({
        repository,
        invites,
        me: (event) => {
          const sub = String(event.requestContext.authorizer.jwt.claims["sub"]);
          return Promise.resolve({ sub, ...people.get(sub)! });
        },
        logger,
        newId: () => "unused",
        newToken: () => TOKEN,
        now: () => now,
        appUrl: APP_URL,
      }),
    ),
    logger,
  );

  async function call(
    routeKey: string,
    {
      sub = "sub-alice",
      workspaceId = WORKSPACE_A,
      inviteId = "",
      body = {} as unknown,
    } = {},
  ) {
    const result = await handler(
      eventFor(routeKey, {
        sub,
        body: JSON.stringify(body),
        pathParameters: { workspaceId, inviteId },
      }),
      fakeContext,
    );
    if (typeof result === "string") throw new Error("expected an object");
    return {
      status: result.statusCode,
      body: result.body ? (JSON.parse(result.body) as unknown) : undefined,
    };
  }

  const invite = (email = "kim@example.test") =>
    call(CREATE, { body: { email, role: "issuer" } });
  const accept = (sub = "sub-kim", token = TOKEN) =>
    call(ACCEPT, { sub, body: { token } });
  const passTime = (seconds: number) => {
    now = new Date(NOW.getTime() + seconds * 1000);
  };

  return {
    call,
    invite,
    accept,
    passTime,
    invites,
    members,
    stored,
    people,
  };
}

describe("creating an invite", () => {
  test("returns the link once and stores only the hash", async () => {
    const { invite, stored } = setup();

    await expect(invite("Kim@Example.Test")).resolves.toEqual({
      status: 201,
      body: { id: hashToken(TOKEN), link: `${APP_URL}/invite#token=${TOKEN}` },
    });
    expect([...stored.values()]).toEqual([
      {
        id: hashToken(TOKEN),
        workspaceId: WORKSPACE_A,
        email: "kim@example.test",
        role: "issuer",
        expiresAt: EXPIRES,
        pending: true,
      },
    ]);
    expect(JSON.stringify([...stored])).not.toContain(TOKEN);
  });

  test("answers 400 for a role of owner", async () => {
    const { call, invites } = setup();

    const { status } = await call(CREATE, {
      body: { email: "kim@example.test", role: "owner" },
    });

    expect(status).toBe(400);
    expect(invites.create).not.toHaveBeenCalled();
  });

  test.each([
    [19, 201],
    [20, 409],
  ])("with %i pending answers %i", async (pending, expected) => {
    const { invite, stored } = setup();
    for (let n = 0; n < pending; n += 1) {
      stored.set(`other-${n}`, {
        id: `other-${n}`,
        workspaceId: WORKSPACE_A,
        email: "lee@example.test",
        role: "viewer",
        expiresAt: EXPIRES,
        pending: true,
      });
    }

    await expect(invite()).resolves.toMatchObject({ status: expected });
  });
});

describe("owner routes", () => {
  test.each(
    ["sub-ed", "sub-ivy", "sub-vic"].flatMap((sub) =>
      [CREATE, LIST, REVOKE].map((routeKey) => [sub, routeKey] as const),
    ),
  )("%s gets 403 on %s", async (sub, routeKey) => {
    const { call, invites } = setup();

    const { status } = await call(routeKey, { sub });

    expect(status).toBe(403);
    expect(invites.create).not.toHaveBeenCalled();
    expect(invites.listPending).not.toHaveBeenCalled();
    expect(invites.revoke).not.toHaveBeenCalled();
  });

  test("lists pending invites without internal fields", async () => {
    const { call, invite } = setup();
    await invite();

    await expect(call(LIST)).resolves.toEqual({
      status: 200,
      body: {
        items: [
          {
            id: hashToken(TOKEN),
            email: "kim@example.test",
            role: "issuer",
            expiresAt: new Date(EXPIRES * 1000).toISOString(),
          },
        ],
      },
    });
  });

  test("revokes with 204 and no body", async () => {
    const { call, invite } = setup();
    await invite();

    await expect(call(REVOKE, { inviteId: hashToken(TOKEN) })).resolves.toEqual(
      { status: 204, body: undefined },
    );
    await expect(call(LIST)).resolves.toMatchObject({ body: { items: [] } });
  });

  test("cannot revoke an invite of another workspace", async () => {
    const { call, accept, stored } = setup();
    await call(CREATE, {
      sub: "sub-bob",
      workspaceId: WORKSPACE_B,
      body: { email: "kim@example.test", role: "viewer" },
    });

    const result = await call(REVOKE, { inviteId: hashToken(TOKEN) });

    expect(result).toEqual(REFUSAL);
    expect(stored.get(hashToken(TOKEN))?.pending).toBe(true);
    await expect(accept()).resolves.toMatchObject({ status: 204 });
  });

  test("does not look up an ID that is not a hash", async () => {
    const { call, invites } = setup();

    const result = await call(REVOKE, { inviteId: "../META" });

    expect(result).toEqual(REFUSAL);
    expect(invites.revoke).not.toHaveBeenCalled();
  });
});

describe("accepting an invite", () => {
  test("makes the invited person a member with that role", async () => {
    const { invite, accept, members } = setup();
    await invite();

    await expect(accept()).resolves.toEqual({ status: 204, body: undefined });
    expect(members.at(-1)).toEqual(member(WORKSPACE_A, "kim", "issuer"));
  });

  type Setup = ReturnType<typeof setup>;

  test.each<[string, (s: Setup) => unknown]>([
    ["an unknown token", (s) => s.accept("sub-kim", "another-token")],
    ["the wrong email", (s) => s.accept("sub-lee")],
    [
      "an unverified email",
      (s) => {
        s.people.set("sub-kim", {
          email: "kim@example.test",
          emailVerified: false,
        });
        return s.accept();
      },
    ],
    [
      "an expired invite",
      (s) => {
        s.passTime(WEEK_SECONDS);
        return s.accept();
      },
    ],
    [
      "a used invite",
      async (s) => {
        await s.accept();
        return s.accept();
      },
    ],
    [
      "a revoked invite",
      async (s) => {
        await s.call(REVOKE, { inviteId: hashToken(TOKEN) });
        return s.accept();
      },
    ],
  ])("refuses %s with the same error", async (_, attempt) => {
    const s = setup();
    await s.invite();

    await expect(attempt(s)).resolves.toEqual(REFUSAL);
    expect(
      s.members.filter((m) => m.sub === "sub-kim").length,
    ).toBeLessThanOrEqual(1);
    expect(s.members.filter((m) => m.sub === "sub-lee")).toEqual([]);
    expect(lines.join("\n")).toContain("invite_refused");
  });

  test("never changes the role of someone already in the workspace", async () => {
    const { invite, accept, members } = setup();
    await invite("alice@example.test");

    await expect(accept("sub-alice")).resolves.toEqual(REFUSAL);
    expect(members.filter((m) => m.sub === "sub-alice")).toEqual([
      member(WORKSPACE_A, "alice", "owner"),
    ]);
  });

  test("answers 400 for a body with no token", async () => {
    const { call, invites } = setup();

    const { status } = await call(ACCEPT, { sub: "sub-kim", body: {} });

    expect(status).toBe(400);
    expect(invites.find).not.toHaveBeenCalled();
  });

  test("never logs the token, the link or the email", async () => {
    const { invite, accept } = setup();

    await invite();
    await accept("sub-lee");
    await accept();

    const text = lines.join("\n");
    expect(text).toContain("invite_refused");
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("/invite#");
    expect(text).not.toContain("@example.test");
  });
});
