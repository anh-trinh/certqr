// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { UserManager } from "oidc-client-ts";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/app.tsx";
import { CONFIG, fakeUser, ORIGIN, testManager } from "./fixtures.ts";

beforeEach(() => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(JSON.stringify({ items: [] }))),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function show(manager: UserManager, path = "/workspaces", failed = false) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App manager={manager} signInFailed={failed} />
    </MemoryRouter>,
  );
}

async function signedIn(): Promise<UserManager> {
  const manager = testManager();
  await manager.storeUser(fakeUser());
  return manager;
}

const workspaces = () =>
  screen.findByRole("heading", { name: "Your workspaces" });
const signInButton = () =>
  screen.findByRole("button", { name: "Sign in with Google" });
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("auth guard", () => {
  test("sends a visitor who is not signed in to the sign-in page", async () => {
    show(testManager());

    expect(await signInButton()).toBeDefined();
    expect(
      screen.queryByRole("heading", { name: "Your workspaces" }),
    ).toBeNull();
  });

  test("treats an expired session as signed out", async () => {
    const manager = testManager();
    await manager.storeUser(fakeUser(-60));

    show(manager);

    expect(await signInButton()).toBeDefined();
  });

  test("shows the workspaces page to a signed-in user", async () => {
    show(await signedIn());

    expect(await workspaces()).toBeDefined();
  });

  test.each(["/", "/sign-in", "/no-such-page"])(
    "takes a signed-in user from %s to their workspaces",
    async (path) => {
      show(await signedIn(), path);

      expect(await workspaces()).toBeDefined();
    },
  );

  test("leaves the page when the session ends", async () => {
    const manager = await signedIn();
    show(manager);
    await workspaces();

    await act(() => manager.removeUser());

    expect(await signInButton()).toBeDefined();
  });
});

describe("signing in", () => {
  test("goes straight to Google", async () => {
    const manager = testManager();
    const redirect = vi.spyOn(manager, "signinRedirect").mockResolvedValue();
    show(manager, "/sign-in");
    await signInButton();

    click("Sign in with Google");

    expect(redirect).toHaveBeenCalledWith({
      // So a person refused an invite can pick another account.
      prompt: "select_account",
      extraQueryParams: { identity_provider: "Google" },
    });
  });

  test("says so when the sign-in page cannot be opened", async () => {
    const manager = testManager();
    vi.spyOn(manager, "signinRedirect").mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show(manager, "/sign-in");
    await signInButton();

    click("Sign in with Google");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Sign-in did not finish",
    );
  });

  test("says so when the return from sign-in failed", async () => {
    show(testManager(), "/sign-in", true);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Sign-in did not finish",
    );
  });
});

describe("signing out", () => {
  test("revokes the refresh token, then ends the session at Cognito", async () => {
    const manager = await signedIn();
    const steps: string[] = [];
    vi.spyOn(manager, "revokeTokens").mockImplementation(async (types) => {
      steps.push(`revoke ${types?.join()}`);
    });
    const remove = manager.removeUser.bind(manager);
    vi.spyOn(manager, "removeUser").mockImplementation(async () => {
      steps.push("forget");
      await remove();
    });
    const redirect = vi
      .spyOn(manager, "signoutRedirect")
      .mockImplementation(async () => {
        steps.push("redirect");
      });
    show(manager);
    await workspaces();

    click("Sign out");
    await signInButton();

    // Forgetting first keeps the ID token out of the logout URL.
    expect(steps).toEqual(["revoke refresh_token", "forget", "redirect"]);
    expect(redirect).toHaveBeenCalledWith({
      extraQueryParams: { client_id: CONFIG.clientId, logout_uri: ORIGIN },
    });
  });

  test("keeps the user signed in and says so when revoking fails", async () => {
    const manager = await signedIn();
    vi.spyOn(manager, "revokeTokens").mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show(manager);
    await workspaces();

    click("Sign out");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Sign-out did not finish",
    );
    expect(await workspaces()).toBeDefined();
  });

  test("says so when the sign-in service session cannot be ended", async () => {
    const manager = await signedIn();
    vi.spyOn(manager, "revokeTokens").mockResolvedValue();
    vi.spyOn(manager, "signoutRedirect").mockRejectedValue(
      new Error("offline"),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show(manager);
    await workspaces();

    click("Sign out");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Sign-out did not finish",
    );
    expect(await signInButton()).toBeDefined();
  });
});
