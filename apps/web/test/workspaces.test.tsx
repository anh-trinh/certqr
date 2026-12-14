// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/app.tsx";
import { fakeUser, testManager } from "./fixtures.ts";

const LINK = "https://app.example.test/invite#token=fake-invite-token";
const SPACE = { id: "ws-1", name: "Robot Club", role: "owner" };
const MEMBERS = {
  items: [{ sub: "s1", email: "sam.sample@example.test", role: "owner" }],
};

type Reply = [status: number, body?: unknown];

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Replies by "METHOD /path"; a list is used up in order, the last one stays.
function api(routes: Record<string, Reply[]>) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const queue = routes[`${init?.method ?? "GET"} ${url}`];
    const reply = queue && (queue.length > 1 ? queue.shift() : queue[0]);
    if (!reply) return Promise.reject(new TypeError("offline"));
    const [status, body] = reply;
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
      }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return fetch;
}

function detail(extra: Record<string, Reply[]> = {}, role = "owner") {
  return api({
    "GET /api/workspaces/ws-1": [[200, { ...SPACE, role }]],
    "GET /api/workspaces/ws-1/members": [[200, MEMBERS]],
    ...extra,
  });
}

async function show(path = "/workspaces") {
  const manager = testManager();
  await manager.storeUser(fakeUser());
  render(
    <MemoryRouter initialEntries={[path]}>
      <App manager={manager} signInFailed={false} />
    </MemoryRouter>,
  );
  return manager;
}

const heading = (name: string) => screen.findByRole("heading", { name });
const click = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const type = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const alertText = async () => (await screen.findByRole("alert")).textContent;
const posts = (fetch: ReturnType<typeof api>) =>
  fetch.mock.calls.filter(([, init]) => init?.method === "POST");

// The field must be marked, focused and described by the message.
function expectInvalid(label: string, message: string) {
  const field = screen.getByLabelText(label);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const described = field.getAttribute("aria-describedby") ?? "";
  expect(document.getElementById(described)?.textContent).toContain(message);
  expect(document.activeElement).toBe(field);
}

describe("the workspaces list", () => {
  test("shows loading, then each workspace with my role", async () => {
    api({ "GET /api/workspaces": [[200, { items: [SPACE] }]] });
    await show();

    expect(await screen.findByText("Loading your workspaces…")).toBeDefined();
    const link = await screen.findByRole("link", { name: "Robot Club" });
    expect(link.getAttribute("href")).toBe("/workspaces/ws-1");
    expect(screen.getByText("owner")).toBeDefined();
  });

  test("says what to do when there is none", async () => {
    api({ "GET /api/workspaces": [[200, { items: [] }]] });
    await show();

    expect(
      await screen.findByText(/You do not have a workspace yet/),
    ).toBeDefined();
  });

  test.each<[string, Reply]>([
    ["a server error", [500]],
    ["a body that is not a list", [200, { items: [{ id: 7 }] }]],
  ])("offers another try after %s", async (_, reply) => {
    api({ "GET /api/workspaces": [reply, [200, { items: [SPACE] }]] });
    await show();
    expect(await alertText()).toContain("Something went wrong");

    await click("Try again");

    expect(
      await screen.findByRole("link", { name: "Robot Club" }),
    ).toBeDefined();
  });

  test("returns to sign-in when the API says the session ended", async () => {
    api({ "GET /api/workspaces": [[401]] });
    await show();

    expect(
      await screen.findByRole("button", { name: "Sign in with Google" }),
    ).toBeDefined();
  });

  test("has the heading focused as soon as it appears", async () => {
    api({ "GET /api/workspaces": [[200, { items: [] }]] });
    // Looks in the same task as the commit, before React runs passive effects.
    let focused: Element | null = null;
    const observer = new MutationObserver(() => {
      if (!screen.queryByRole("heading", { name: "Your workspaces" })) return;
      observer.disconnect();
      focused = document.activeElement;
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await show();

    const title = await heading("Your workspaces");
    expect(focused).toBe(title);
  });

  test("moves focus to the page heading and names the tab", async () => {
    api({ "GET /api/workspaces": [[200, { items: [] }]] });
    await show();

    const title = await heading("Your workspaces");

    expect(document.activeElement).toBe(title);
    expect(document.title).toBe("Your workspaces - CertQR");
  });
});

describe("creating a workspace", () => {
  const EMPTY: Reply[] = [[200, { items: [] }]];

  test.each([
    ["   ", "Enter a name"],
    ["a".repeat(101), "100 characters or fewer"],
  ])("refuses the name %j without calling the API", async (name, message) => {
    const fetch = api({ "GET /api/workspaces": EMPTY });
    await show();

    await type("Workspace name", name);
    await click("Create workspace");

    expectInvalid("Workspace name", message);
    expect(posts(fetch)).toHaveLength(0);
  });

  test("counts characters, not UTF-16 units, as the API does", async () => {
    const fetch = detail({
      "GET /api/workspaces": EMPTY,
      "POST /api/workspaces": [[201, { id: "ws-1" }]],
    });
    await show();

    await type("Workspace name", "😀".repeat(100));
    await click("Create workspace");

    await heading("Robot Club");
    expect(posts(fetch)).toHaveLength(1);
  });

  test("sends the trimmed name and opens the new workspace", async () => {
    const fetch = detail({
      "GET /api/workspaces": EMPTY,
      "POST /api/workspaces": [[201, { id: "ws-1" }]],
    });
    await show();

    await type("Workspace name", "  Robot Club ");
    await click("Create workspace");

    expect(await heading("Robot Club")).toBeDefined();
    expect(posts(fetch)[0]?.[1]?.body).toBe('{"name":"Robot Club"}');
  });

  test("ties a name the server refuses to the field", async () => {
    api({ "GET /api/workspaces": EMPTY, "POST /api/workspaces": [[400]] });
    await show();

    await type("Workspace name", "Robot Club");
    await click("Create workspace");
    await screen.findByText(/This name is not accepted/);

    expectInvalid("Workspace name", "This name is not accepted");
  });

  test.each<[Reply, string]>([
    [[409], "most allowed"],
    [[500], "Something went wrong"],
  ])("explains answer %j", async (reply, message) => {
    api({ "GET /api/workspaces": EMPTY, "POST /api/workspaces": [reply] });
    await show();

    await type("Workspace name", "Robot Club");
    await click("Create workspace");

    expect(await alertText()).toContain(message);
  });
});

describe("a workspace", () => {
  test("lists the members and my role", async () => {
    detail();
    await show("/workspaces/ws-1");

    expect(await heading("Robot Club")).toBeDefined();
    expect(await screen.findByRole("table", { name: "Members" })).toBeDefined();
    expect(
      screen.getByRole("cell", { name: "sam.sample@example.test" }),
    ).toBeDefined();
    expect(screen.getByText("Your role: owner")).toBeDefined();
  });

  test("hides the invite form from someone who is not an owner", async () => {
    detail({}, "viewer");
    await show("/workspaces/ws-1");
    await screen.findByRole("table", { name: "Members" });

    expect(screen.queryByLabelText("Email address")).toBeNull();
  });

  test("says when the workspace is not available", async () => {
    api({
      "GET /api/workspaces/ws-1": [[404]],
      "GET /api/workspaces/ws-1/members": [[404]],
    });
    await show("/workspaces/ws-1");

    expect(await alertText()).toContain("This workspace is not available");
  });

  test("offers another try when the members do not load", async () => {
    detail({
      "GET /api/workspaces/ws-1/members": [[500], [200, { items: [] }]],
    });
    await show("/workspaces/ws-1");

    await click("Try again");

    expect(await screen.findByText("No members yet.")).toBeDefined();
  });
});

describe("inviting", () => {
  const INVITES = "POST /api/workspaces/ws-1/invites";
  const CREATED: Reply[] = [[201, { id: "i1", link: LINK }]];

  async function invite(email = "new.person@example.test") {
    await type("Email address", email);
    await click("Create invite link");
  }

  function clipboard(writeText: (text: string) => Promise<void>) {
    vi.stubGlobal("navigator", { clipboard: { writeText } });
  }

  test.each(["", "not-an-email", `${"a".repeat(250)}@x.test`])(
    "refuses the address %j without calling the API",
    async (email) => {
      const fetch = detail();
      await show("/workspaces/ws-1");

      await invite(email);

      expectInvalid("Email address", "Enter an email address");
      expect(posts(fetch)).toHaveLength(0);
    },
  );

  test("sends the role and shows the link, with focus on it", async () => {
    const fetch = detail({ [INVITES]: CREATED });
    await show("/workspaces/ws-1");

    await type("Role", "issuer");
    await invite();

    const field = await screen.findByLabelText("Invite link");
    expect((field as HTMLInputElement).value).toBe(LINK);
    expect(document.activeElement).toBe(field);
    expect(posts(fetch)[0]?.[1]?.body).toBe(
      '{"email":"new.person@example.test","role":"issuer"}',
    );
    // Shown once: never kept where another page could read it.
    expect(JSON.stringify(window.sessionStorage)).not.toContain("fake-invite");
  });

  test("has the link focused and selected as soon as it appears", async () => {
    detail({ [INVITES]: CREATED });
    await show("/workspaces/ws-1");
    // Looks in the same task as the commit, before React runs passive effects.
    let focused: Element | null = null;
    let selected = "";
    const observer = new MutationObserver(() => {
      const field = screen.queryByLabelText<HTMLInputElement>("Invite link");
      if (!field) return;
      observer.disconnect();
      focused = document.activeElement;
      selected = field.value.slice(
        field.selectionStart ?? 0,
        field.selectionEnd ?? 0,
      );
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await invite();

    const field = await screen.findByLabelText("Invite link");
    expect(focused).toBe(field);
    expect(selected).toBe(LINK);
  });

  test("copies the link and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    detail({ [INVITES]: CREATED });
    await show("/workspaces/ws-1");
    await invite();
    clipboard(writeText);

    await click("Copy link");

    expect(await screen.findByText("Link copied.")).toBeDefined();
    expect(writeText).toHaveBeenCalledWith(LINK);
  });

  test("says how to copy by hand when copying fails", async () => {
    detail({ [INVITES]: CREATED });
    await show("/workspaces/ws-1");
    await invite();
    clipboard(() => Promise.reject(new Error("denied")));

    await click("Copy link");

    expect(await screen.findByText(/copy it yourself/)).toBeDefined();
  });

  test("keeps the message when copying right as the link appears", async () => {
    detail({ [INVITES]: CREATED });
    await show("/workspaces/ws-1");
    clipboard(() => Promise.resolve());
    // Clicks in the same task as the commit, before React runs its effects.
    const observer = new MutationObserver(() => {
      const button = screen.queryByRole("button", { name: "Copy link" });
      if (!button) return;
      observer.disconnect();
      button.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await invite();

    expect(await screen.findByText("Link copied.")).toBeDefined();
  });

  test("keeps the link when a reload after token renewal fails", async () => {
    detail({ [INVITES]: CREATED });
    const manager = await show("/workspaces/ws-1");
    await invite();
    await screen.findByLabelText("Invite link");
    // Every read fails from now on, as in a short network drop.
    const failing = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 500 })),
    );
    vi.stubGlobal("fetch", failing);

    // What silent renewal does: the user changes, so every read repeats.
    await act(() =>
      manager.events.load(Object.assign(fakeUser(), { access_token: "new" })),
    );

    await vi.waitFor(() => expect(failing).toHaveBeenCalled());
    expect(screen.getByLabelText("Invite link")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test.each<[Reply, string]>([
    [[409], "too many invites waiting"],
    [[500], "Something went wrong"],
  ])("explains answer %j", async (reply, message) => {
    detail({ [INVITES]: [reply] });
    await show("/workspaces/ws-1");

    await invite();

    expect(await alertText()).toContain(message);
  });
});
