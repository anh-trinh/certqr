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
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/app.tsx";
import { captureInvite, pendingInvite } from "../src/invites/pending-invite.ts";
import { fakeUser, testManager } from "./fixtures.ts";

const TOKEN = "fake-invite-token_0123";

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(pathname: string, hash: string) {
  const replaceState = vi.fn();
  captureInvite({ pathname, hash }, { replaceState });
  return replaceState;
}

function show(manager: UserManager, path = "/invite") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App manager={manager} signInFailed={false} />
    </MemoryRouter>,
  );
}

async function signedIn(): Promise<UserManager> {
  const manager = testManager();
  await manager.storeUser(fakeUser());
  return manager;
}

function answering(...statuses: number[]) {
  const fetch = vi.fn(() =>
    Promise.resolve(new Response(null, { status: statuses.shift() ?? 500 })),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const button = (name: string) => screen.findByRole("button", { name });
const click = async (name: string) => fireEvent.click(await button(name));
const heading = (name: string) => screen.findByRole("heading", { name });

describe("opening an invite link", () => {
  test("keeps the token and takes it out of the address bar", () => {
    const replaceState = open("/invite", `#token=${TOKEN}`);

    expect(pendingInvite()).toBe(TOKEN);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/invite");
  });

  test("ignores a token on any other page", () => {
    const replaceState = open("/", `#token=${TOKEN}`);

    expect(pendingInvite()).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  test.each(["#token=", "#token=<script>", `#token=${"a".repeat(129)}`])(
    "does not keep %s",
    (hash) => {
      open("/invite", hash);

      expect(pendingInvite()).toBeNull();
    },
  );
});

describe("the invite page", () => {
  test("asks a visitor to sign in and keeps the invite", async () => {
    open("/invite", `#token=${TOKEN}`);

    show(testManager());

    expect(await button("Sign in with Google")).toBeDefined();
    expect(pendingInvite()).toBe(TOKEN);
  });

  test("is where a signed-in user with an invite lands", async () => {
    open("/invite", `#token=${TOKEN}`);

    show(await signedIn(), "/");

    expect(await heading("Join a workspace")).toBeDefined();
    expect(screen.getByText("sam.sample@example.test")).toBeDefined();
  });

  test("sends nothing until the user accepts", async () => {
    const fetch = answering(204);
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());

    await button("Accept invite");

    expect(fetch).not.toHaveBeenCalled();
  });

  test("accepts with the access token, then forgets the invite", async () => {
    const fetch = answering(204);
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());

    await click("Accept invite");

    expect((await screen.findByRole("status")).textContent).toContain(
      "You joined the workspace",
    );
    expect(fetch).toHaveBeenCalledWith("/api/invites/accept", {
      method: "POST",
      headers: {
        authorization: "Bearer fake-access-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ token: TOKEN }),
    });
    expect(pendingInvite()).toBeNull();
  });

  test("explains a refusal and keeps the invite for another account", async () => {
    answering(404);
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());

    await click("Accept invite");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "cannot be accepted",
    );
    expect(pendingInvite()).toBe(TOKEN);
  });

  test.each([
    [
      "a server error",
      () => Promise.resolve(new Response(null, { status: 500 })),
    ],
    ["no network", () => Promise.reject(new TypeError("offline"))],
  ])("lets the user try again after %s", async (_, fail) => {
    vi.stubGlobal("fetch", vi.fn(fail));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());

    await click("Accept invite");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Try again",
    );
    expect(await button("Accept invite")).toBeDefined();
  });

  test("forgets the invite when the user leaves for their workspaces", async () => {
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());

    await click("Go to your workspaces");

    expect(await heading("Your workspaces")).toBeDefined();
    expect(pendingInvite()).toBeNull();
  });

  // Only the fragment changes, so the page does not load again.
  function openSecondLink(token: string) {
    window.history.replaceState(null, "", `/invite#token=${token}`);
    fireEvent(window, new HashChangeEvent("hashchange"));
  }

  test("takes a second link opened on the same page", async () => {
    const fetch = answering(404, 204);
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());
    await click("Accept invite");
    await screen.findByRole("alert");

    openSecondLink("second-fake-token");

    expect(window.location.hash).toBe("");
    await click("Accept invite");
    await screen.findByRole("status");
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/invites/accept",
      expect.objectContaining({
        body: JSON.stringify({ token: "second-fake-token" }),
      }),
    );
  });

  test("keeps a second link that arrives while the first is sending", async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
    );
    open("/invite", `#token=${TOKEN}`);
    show(await signedIn());
    await click("Accept invite");

    openSecondLink("second-fake-token");
    await act(async () => answer(new Response(null, { status: 204 })));

    expect(pendingInvite()).toBe("second-fake-token");
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("goes to the workspaces when there is no invite", async () => {
    show(await signedIn());

    expect(await heading("Your workspaces")).toBeDefined();
  });
});
