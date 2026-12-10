import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLogger } from "../http/logger.ts";
import { eventFor } from "../http/test-events.ts";
import { workspaceGuard } from "./access.ts";
import type { Membership } from "./domain/workspace.ts";

const WORKSPACE_A = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_B = "22222222-2222-4222-8222-222222222222";

const ALICE: Membership = {
  workspaceId: WORKSPACE_A,
  sub: "sub-alice",
  email: "alice@example.test",
  role: "viewer",
};

let denials: string[];

beforeEach(() => {
  // Dev mode makes the logger write through the global console.
  vi.stubEnv("POWERTOOLS_DEV", "true");
  denials = [];
  vi.spyOn(console, "warn").mockImplementation((line: string) => {
    denials.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function setup() {
  const findMembership = vi.fn((workspaceId: string, sub: string) =>
    Promise.resolve(
      workspaceId === ALICE.workspaceId && sub === ALICE.sub
        ? ALICE
        : undefined,
    ),
  );
  const guard = workspaceGuard({ findMembership }, createLogger());
  return { guard, findMembership };
}

function request(workspaceId: string, sub = ALICE.sub) {
  return eventFor("GET /api/workspaces/{workspaceId}", {
    sub,
    pathParameters: { workspaceId },
  });
}

describe("workspace guard", () => {
  test("returns the membership when the role allows the action", async () => {
    const { guard } = setup();

    await expect(
      guard(request(WORKSPACE_A), "workspace:read"),
    ).resolves.toEqual(ALICE);
    expect(denials).toHaveLength(0);
  });

  test("answers not-found for another workspace and logs it once", async () => {
    const { guard } = setup();

    await expect(
      guard(request(WORKSPACE_B), "workspace:read"),
    ).rejects.toMatchObject({ kind: "not-found" });

    expect(denials).toHaveLength(1);
    expect(JSON.parse(denials[0] ?? "")).toMatchObject({
      message: "access_denied",
      sub: ALICE.sub,
      target: WORKSPACE_B,
      action: "workspace:read",
      correlationId: "req-abc",
    });
  });

  test("answers forbidden to a member whose role is too low", async () => {
    const { guard } = setup();

    await expect(
      guard(request(WORKSPACE_A), "invites:create"),
    ).rejects.toMatchObject({ kind: "forbidden" });
    expect(denials).toHaveLength(1);
  });

  test("reads nothing for an id that is not a workspace id", async () => {
    const { guard, findMembership } = setup();

    await expect(
      guard(request("x".repeat(3000)), "workspace:read"),
    ).rejects.toMatchObject({ kind: "not-found" });

    expect(findMembership).not.toHaveBeenCalled();
    const logged = JSON.parse(denials[0] ?? "") as { target: string };
    expect(logged.target).toHaveLength(64);
  });

  test("refuses a request without a sub before any read", async () => {
    const { guard, findMembership } = setup();

    await expect(
      guard(request(WORKSPACE_A, ""), "workspace:read"),
    ).rejects.toMatchObject({ kind: "unauthenticated" });
    expect(findMembership).not.toHaveBeenCalled();
  });
});
