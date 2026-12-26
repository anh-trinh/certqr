// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/app.tsx";
import { fakeUser, testManager } from "./fixtures.ts";

const CLASS_PATH = "/workspaces/ws-1/classes/c-1";
const CLASS = {
  id: "c-1",
  name: "Scratch Basics",
  teacherName: "Ms Kim",
  issueDate: "2026-03-14",
};
const link = (n: number) => `https://scratch.mit.edu/projects/${String(n)}/`;

type Reply = [status: number, body?: unknown];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function api(routes: Record<string, Reply>) {
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const reply = routes[`${init?.method ?? "GET"} ${url}`];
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

function classRoutes(role: string, extra: Record<string, Reply> = {}) {
  return api({
    "GET /api/workspaces/ws-1": [200, { id: "ws-1", name: "Club", role }],
    [`GET /api${"/workspaces/ws-1/classes/c-1"}`]: [200, CLASS],
    "GET /api/workspaces/ws-1/classes/c-1/students": [200, { items: [] }],
    ...extra,
  });
}

async function show(path: string) {
  const manager = testManager();
  await manager.storeUser(fakeUser());
  render(
    <MemoryRouter initialEntries={[path]}>
      <App manager={manager} signInFailed={false} />
    </MemoryRouter>,
  );
}

const paste = async (text: string) =>
  fireEvent.change(
    await screen.findByLabelText("Students from your spreadsheet"),
    {
      target: { value: text },
    },
  );

const posted = (fetch: ReturnType<typeof api>) =>
  fetch.mock.calls.filter(([, init]) => init?.method === "POST");

describe("class page", () => {
  test("previews an Excel paste and saves the rows", async () => {
    const fetch = classRoutes("issuer", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [201, { added: 2 }],
    });
    await show(CLASS_PATH);

    await paste(`Thắng\tNguyễn Đức\t${link(1)}\r\nMai\tTran\t${link(2)}`);
    const preview = screen.getByRole("table", { name: /Preview: 2 students/ });
    expect(within(preview).getByText("Nguyễn Đức")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(await screen.findByText("Saved 2 students.")).toBeTruthy();
    expect(JSON.parse(String(posted(fetch)[0]?.[1]?.body))).toEqual({
      rows: [
        { givenName: "Thắng", familyName: "Nguyễn Đức", scratchUrl: link(1) },
        { givenName: "Mai", familyName: "Tran", scratchUrl: link(2) },
      ],
    });
  });

  test("shows a bad line by number, tied to the box, and saves nothing", async () => {
    const fetch = classRoutes("owner");
    await show(CLASS_PATH);

    await paste(`Mai,Tran,${link(1)}\nLinh,Le,${link(2)}\nBao,Pham,not-a-link`);
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    const box = screen.getByLabelText("Students from your spreadsheet");
    const problem = screen.getByText(/Line 3: the Scratch link must look like/);
    const ids = (box.getAttribute("aria-describedby") ?? "").split(" ");
    expect(
      ids.some((id) => document.getElementById(id)?.contains(problem)),
    ).toBe(true);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(box);
    expect(posted(fetch)).toHaveLength(0);
  });

  test("a refused save says to check the lines, not that a project repeats", async () => {
    classRoutes("issuer", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [400],
    });
    await show(CLASS_PATH);

    await paste(`Mai,Tran,${link(1)}`);
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(
      await screen.findByText(
        "Not saved. Check every line, and that this class has room.",
      ),
    ).toBeTruthy();
  });

  test("keeps the room count right when the list will not reload after a save", async () => {
    const fetch = classRoutes("issuer", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [201, { added: 1 }],
    });
    await show(CLASS_PATH);
    await paste(`Mai,Tran,${link(1)}`);
    expect(await screen.findByText(/Up to 60 more students/)).toBeTruthy();

    // The reload after the save gets no answer.
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url, init) =>
      url.endsWith("/students") && !init?.method
        ? Promise.reject(new TypeError("offline"))
        : answer(url, init),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(await screen.findByText("Saved 1 student.")).toBeTruthy();
    await paste(`Linh,Le,${link(2)}`);
    expect(screen.getByText(/Up to 59 more students/)).toBeTruthy();
  });

  test("a viewer is told why there are no students and none are asked for", async () => {
    const fetch = classRoutes("viewer");
    await show(CLASS_PATH);

    expect(
      await screen.findByText(
        "Only issuers and owners can see and add students.",
      ),
    ).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain(
      "/api/workspaces/ws-1/classes/c-1/students",
    );
  });
});

describe("classes page", () => {
  test("creates a class from a saved template and opens it", async () => {
    const fetch = api({
      "GET /api/workspaces/ws-1": [
        200,
        { id: "ws-1", name: "Club", role: "issuer" },
      ],
      "GET /api/workspaces/ws-1/classes": [200, { items: [] }],
      "GET /api/workspaces/ws-1/templates": [
        200,
        { items: [{ id: "t-1", name: "Space", versions: [{ version: 2 }] }] },
      ],
      "POST /api/workspaces/ws-1/classes": [201, { id: "c-1" }],
      "GET /api/workspaces/ws-1/classes/c-1": [200, CLASS],
      "GET /api/workspaces/ws-1/classes/c-1/students": [200, { items: [] }],
    });
    await show("/workspaces/ws-1/classes");

    fireEvent.change(await screen.findByLabelText("Course name"), {
      target: { value: "Scratch Basics" },
    });
    fireEvent.change(screen.getByLabelText("Teacher name"), {
      target: { value: "Ms Kim" },
    });
    fireEvent.change(screen.getByLabelText("Certificate date"), {
      target: { value: "2026-03-14" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create class" }));

    expect(
      await screen.findByRole("heading", { name: "Scratch Basics" }),
    ).toBeTruthy();
    expect(JSON.parse(String(posted(fetch)[0]?.[1]?.body))).toEqual({
      name: "Scratch Basics",
      teacherName: "Ms Kim",
      issueDate: "2026-03-14",
      templateId: "t-1",
      templateVersion: 2,
    });
  });

  test("names each empty field and posts nothing", async () => {
    const fetch = api({
      "GET /api/workspaces/ws-1": [
        200,
        { id: "ws-1", name: "Club", role: "owner" },
      ],
      "GET /api/workspaces/ws-1/classes": [200, { items: [] }],
      "GET /api/workspaces/ws-1/templates": [
        200,
        { items: [{ id: "t-1", name: "Space", versions: [{ version: 1 }] }] },
      ],
    });
    await show("/workspaces/ws-1/classes");

    fireEvent.click(
      await screen.findByRole("button", { name: "Create class" }),
    );

    expect(screen.getByText("Enter a course name.")).toBeTruthy();
    expect(screen.getByText("Enter the teacher's name.")).toBeTruthy();
    expect(
      screen.getByText("Choose the date for the certificates."),
    ).toBeTruthy();
    expect(posted(fetch)).toHaveLength(0);
  });
});
