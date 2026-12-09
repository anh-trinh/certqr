// @vitest-environment jsdom
import type { INavigator } from "oidc-client-ts";
import { afterEach, describe, expect, test, vi } from "vitest";
import { completeSignIn } from "../src/auth/user-manager.ts";
import { CONFIG, fakeUser, ORIGIN, testManager } from "./fixtures.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function stored(storage: Storage): string {
  return JSON.stringify({ ...storage });
}

// Stands in for the browser leaving for the sign-in page.
function captureNavigation() {
  const visited: string[] = [];
  const navigator: INavigator = {
    prepare: async () => ({
      navigate: async ({ url }) => {
        visited.push(url);
        return { url };
      },
      close: () => undefined,
    }),
    callback: async () => undefined,
  };
  return { navigator, visited };
}

function fakeTokenEndpoint(): void {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const idToken = `${encode({ alg: "RS256" })}.${encode({
    sub: "fake-subject",
    iss: CONFIG.authority,
    aud: CONFIG.clientId,
  })}.fake-signature`;
  vi.stubGlobal("fetch", async () =>
    Response.json({
      access_token: "fake-access-token",
      refresh_token: "fake-refresh-token",
      id_token: idToken,
      token_type: "Bearer",
      expires_in: 3600,
    }),
  );
}

describe("token storage", () => {
  test("keeps a signed-in user out of Web Storage", async () => {
    const manager = testManager();

    await manager.storeUser(fakeUser());

    expect(await manager.getUser()).toMatchObject({
      access_token: "fake-access-token",
    });
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
  });

  test("runs the code flow with PKCE and stores no token", async () => {
    const { navigator, visited } = captureNavigation();
    const manager = testManager({}, navigator);

    await manager.signinRedirect();
    const request = new URL(visited[0]!);
    // Only the PKCE state survives the redirect, and only for this tab.
    expect(window.localStorage).toHaveLength(0);
    expect(stored(window.sessionStorage)).toContain("code_verifier");

    fakeTokenEndpoint();
    const state = request.searchParams.get("state")!;
    const result = await completeSignIn(
      manager,
      `${ORIGIN}/?code=fake-code&state=${state}`,
    );

    expect(request.searchParams.get("response_type")).toBe("code");
    expect(request.searchParams.get("code_challenge_method")).toBe("S256");
    expect(request.searchParams.get("redirect_uri")).toBe(ORIGIN);
    expect(request.searchParams.get("scope")).toBe("openid email profile");
    expect(result).toBe("signed-in");
    expect((await manager.getUser())?.access_token).toBe("fake-access-token");
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
  });
});

describe("returning from sign-in", () => {
  test("does nothing on an ordinary page load", async () => {
    const result = await completeSignIn(testManager(), `${ORIGIN}/workspaces`);

    expect(result).toBe("none");
  });

  test("reports a response that this tab did not ask for", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await completeSignIn(
      testManager(),
      `${ORIGIN}/?code=fake-code&state=forged`,
    );

    expect(result).toBe("failed");
    expect(log).toHaveBeenCalledOnce();
  });
});
