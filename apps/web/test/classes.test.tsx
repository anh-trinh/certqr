// @vitest-environment jsdom
import {
  act,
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

    await paste(
      `Thắng\tNguyễn Đức\t${link(1)}\tCat Game\r\nMai\tTran\t${link(2)}\tCat Game`,
    );
    const preview = screen.getByRole("table", { name: /Preview: 2 students/ });
    expect(within(preview).getByText("Nguyễn Đức")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(await screen.findByText("Saved 2 students.")).toBeTruthy();
    expect(JSON.parse(String(posted(fetch)[0]?.[1]?.body))).toEqual({
      rows: [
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
          projectTitle: "Cat Game",
        },
      ],
    });
  });

  test("shows a bad line by number, saves the rest and keeps the bad line", async () => {
    const fetch = classRoutes("owner", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [201, { added: 2 }],
    });
    await show(CLASS_PATH);

    const bad = "Bao,Pham,not-a-link,Dog Maze";
    await paste(
      `Mai,Tran,${link(1)},Cat Game\n${bad}\nLinh,Le,${link(2)},Cat Game`,
    );
    const box = screen.getByLabelText<HTMLTextAreaElement>(
      "Students from your spreadsheet",
    );
    const problem = screen.getByText(/Line 2: the Scratch link must look like/);
    const ids = (box.getAttribute("aria-describedby") ?? "").split(" ");
    expect(
      ids.some((id) => document.getElementById(id)?.contains(problem)),
    ).toBe(true);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(
      await screen.findByText(/^Saved 2 students\. 1 line was not saved/),
    ).toBeTruthy();
    expect(box.value).toBe(bad);
    const body = JSON.parse(String(posted(fetch)[0]?.[1]?.body)) as {
      rows: { givenName: string }[];
    };
    expect(body.rows.map(({ givenName }) => givenName)).toEqual([
      "Mai",
      "Linh",
    ]);
  });

  test("says the class is too full even while another line has an error", async () => {
    const saved = [901, 902].map((n) => ({
      id: `s-${String(n)}`,
      givenName: "Linh",
      familyName: "Le",
      scratchUrl: link(n),
      projectTitle: "Cat Game",
    }));
    classRoutes("owner", {
      "GET /api/workspaces/ws-1/classes/c-1/students": [200, { items: saved }],
    });
    await show(CLASS_PATH);

    const lines = Array.from(
      { length: 59 },
      (_, i) => `Mai,Tran,${link(i + 1)},Cat Game`,
    );
    await paste([...lines, "Bao,Pham,not-a-link,Dog Maze"].join("\n"));

    expect(screen.getByText(/so 58 more fit\. Remove 1 lines?\./)).toBeTruthy();
    expect(screen.getByText(/Line 60:/)).toBeTruthy();
  });

  test("sends nothing and returns to the box when every line is bad", async () => {
    const fetch = classRoutes("owner");
    await show(CLASS_PATH);

    await paste("Bao,Pham,not-a-link,Dog Maze");
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(document.activeElement).toBe(
      screen.getByLabelText("Students from your spreadsheet"),
    );
    expect(posted(fetch)).toHaveLength(0);
  });

  test("a refused save says to check the lines, not that a project repeats", async () => {
    classRoutes("issuer", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [400],
    });
    await show(CLASS_PATH);

    await paste(`Mai,Tran,${link(1)},Cat Game`);
    fireEvent.click(screen.getByRole("button", { name: "Save students" }));

    expect(
      await screen.findByText(
        "Not saved. Check every line, that no project is in this class already, and that this class has room.",
      ),
    ).toBeTruthy();
  });

  test("keeps the room count right when the list will not reload after a save", async () => {
    const fetch = classRoutes("issuer", {
      "POST /api/workspaces/ws-1/classes/c-1/students": [201, { added: 1 }],
    });
    await show(CLASS_PATH);
    await paste(`Mai,Tran,${link(1)},Cat Game`);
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
    await paste(`Linh,Le,${link(2)},Cat Game`);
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

describe("project check", () => {
  const STUDENTS = "/api/workspaces/ws-1/classes/c-1/students";
  const student = (n: number, givenName: string, confirmed = false) => ({
    id: `s-${String(n)}`,
    givenName,
    familyName: "Tran",
    scratchUrl: link(n),
    projectTitle: `Game ${String(n)}`,
    ...(confirmed && {
      confirmation: { by: "sub-kim", at: "2026-03-01T00:00:00.000Z" },
    }),
  });
  const list = (...items: unknown[]): Reply => [200, { items }];
  const players = () => document.querySelectorAll("iframe");
  const check = async (name: string) =>
    fireEvent.click(
      await screen.findByRole("button", {
        name: `Check project of ${name} Tran`,
      }),
    );
  const tick = () =>
    screen.getByRole<HTMLInputElement>("checkbox", {
      name: "This project is shared and belongs to this student",
    });

  test("loads nothing from Scratch until a button is pressed, then one player", async () => {
    classRoutes("issuer", {
      [`GET ${STUDENTS}`]: list(student(1, "Mai"), student(2, "Linh")),
    });
    await show(CLASS_PATH);

    await screen.findByRole("table", { name: "Students (2)" });
    expect(players()).toHaveLength(0);

    await check("Mai");
    await check("Linh");

    expect([...players()].map((frame) => frame.getAttribute("src"))).toEqual([
      "https://scratch.mit.edu/projects/2/embed",
    ]);
    const panel = screen.getByRole("region", { name: "Linh Tran" });
    expect(within(panel).getByText("Game 2")).toBeTruthy();
  });

  test("counts the confirmed rows and names those that block issuing", async () => {
    classRoutes("owner", {
      [`GET ${STUDENTS}`]: list(student(1, "Mai", true), student(2, "Linh")),
    });
    await show(CLASS_PATH);

    expect(await screen.findByText("1 of 2 rows confirmed.")).toBeTruthy();
    expect(
      screen.getByText(
        "Certificates cannot be issued yet. Check the project of: Linh Tran.",
      ),
    ).toBeTruthy();
  });

  test("ticking sends what is on screen and keeps the player open", async () => {
    const fetch = classRoutes("issuer");
    let confirmed = false;
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url, init) => {
      if (url === STUDENTS) {
        const items = [student(1, "Mai", confirmed)];
        return Promise.resolve(new Response(JSON.stringify({ items })));
      }
      if (url === `${STUDENTS}/s-1/confirmation`) {
        confirmed = init?.method === "PUT";
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return answer(url, init);
    });
    await show(CLASS_PATH);
    await check("Mai");

    fireEvent.click(tick());

    expect(await screen.findByText("1 of 1 rows confirmed.")).toBeTruthy();
    expect(tick().checked).toBe(true);
    expect(players()).toHaveLength(1);
    const sent = fetch.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(sent?.[1]?.body))).toEqual({
      scratchUrl: link(1),
      projectTitle: "Game 1",
    });

    fireEvent.click(tick());

    expect(await screen.findByText("0 of 1 rows confirmed.")).toBeTruthy();
    expect(fetch.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(
      true,
    );
  });

  test("says to look again when the row changed under the teacher", async () => {
    classRoutes("issuer", {
      [`GET ${STUDENTS}`]: list(student(1, "Mai")),
      [`PUT ${STUDENTS}/s-1/confirmation`]: [409],
    });
    await show(CLASS_PATH);
    await check("Mai");

    fireEvent.click(tick());

    expect(
      await screen.findByText(
        "Not saved: the link or title has changed. Check the project again.",
      ),
    ).toBeTruthy();
    expect(tick().checked).toBe(false);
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

const ISSUE = "POST /api/workspaces/ws-1/classes/c-1/issue";
const JOB = "GET /api/workspaces/ws-1/issue-jobs/j-1";
const CONFIRMED = {
  id: "s-1",
  givenName: "Mai",
  familyName: "Tran",
  scratchUrl: link(1),
  projectTitle: "Cat Game",
  confirmation: { by: "sub-kim", at: "2026-03-01T00:00:00.000Z" },
};
const job = (done: number, failed: number): Reply => [
  200,
  { jobId: "j-1", total: 2, pending: 2 - done - failed, done, failed },
];

function issueRoutes(students: unknown[], extra: Record<string, Reply> = {}) {
  const routes: Record<string, Reply> = {
    "GET /api/workspaces/ws-1": [
      200,
      { id: "ws-1", name: "Club", role: "issuer" },
    ],
    "GET /api/workspaces/ws-1/classes/c-1": [200, CLASS],
    "GET /api/workspaces/ws-1/classes/c-1/students": [200, { items: students }],
    ...extra,
  };
  return { routes, fetch: api(routes) };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

// The page loads on real timers; polling then runs on fake ones.
async function issueWithConsent() {
  await show(CLASS_PATH);
  const consent = await screen.findByRole("checkbox", {
    name: /Parents agreed/,
  });
  vi.useFakeTimers();
  fireEvent.click(consent);
  fireEvent.click(screen.getByRole("button", { name: "Issue certificates" }));
  await wait(0);
}

describe("issuing certificates", () => {
  afterEach(() => vi.useRealTimers());

  test("is not offered while a row is unconfirmed", async () => {
    issueRoutes([{ ...CONFIRMED, confirmation: undefined }]);
    await show(CLASS_PATH);

    await screen.findByText(/cannot be issued yet/);
    expect(
      screen.queryByRole("button", { name: "Issue certificates" }),
    ).toBeNull();
  });

  test("needs the consent box ticked", async () => {
    const { fetch } = issueRoutes([CONFIRMED]);
    await show(CLASS_PATH);

    const button = await screen.findByRole("button", {
      name: "Issue certificates",
    });
    fireEvent.click(button);

    expect(posted(fetch)).toHaveLength(0);
  });

  test("sends the consent and reports progress every 3 s until done", async () => {
    const { routes, fetch } = issueRoutes([CONFIRMED], {
      [ISSUE]: [202, { jobId: "j-1", total: 2 }],
      [JOB]: job(0, 0),
    });
    const polls = () =>
      fetch.mock.calls.filter(([url]) => url.includes("issue-jobs")).length;
    await issueWithConsent();

    expect(JSON.parse(String(posted(fetch)[0]?.[1]?.body))).toEqual({
      consent: true,
      consentVersion: "2026-12-27",
    });
    expect(screen.getByText("0 of 2 certificates ready.")).toBeTruthy();

    routes[JOB] = job(1, 1);
    await wait(3000);
    expect(
      screen.getByText("1 of 2 certificates ready. 1 failed."),
    ).toBeTruthy();

    const before = polls();
    await wait(9000);
    expect(polls()).toBe(before);
  });

  test("checks again after issuing a second time", async () => {
    const { routes } = issueRoutes([CONFIRMED], {
      [ISSUE]: [202, { jobId: "j-1", total: 2 }],
      [JOB]: job(1, 1),
    });
    await issueWithConsent();

    routes[JOB] = job(2, 0);
    fireEvent.click(screen.getByRole("button", { name: "Issue certificates" }));
    await wait(0);

    expect(screen.getByText("2 of 2 certificates ready.")).toBeTruthy();
  });

  test("keeps checking after a failed check", async () => {
    const { routes } = issueRoutes([CONFIRMED], {
      [ISSUE]: [202, { jobId: "j-1", total: 2 }],
      [JOB]: [500],
    });
    await issueWithConsent();

    expect(screen.getByText(/Trying again/)).toBeTruthy();
    routes[JOB] = job(2, 0);
    await wait(3000);
    expect(screen.getByText("2 of 2 certificates ready.")).toBeTruthy();
  });

  test("says when issuing did not start", async () => {
    issueRoutes([CONFIRMED], { [ISSUE]: [500] });
    await issueWithConsent();

    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("downloading certificates", () => {
  afterEach(() => vi.useRealTimers());

  const FILES = "GET /api/workspaces/ws-1/issue-jobs/j-1/downloads";
  const ISSUED = { ...CONFIRMED, jobId: "j-1" };
  const status = (pdf: string): Reply => [
    200,
    { jobId: "j-1", total: 1, pending: 0, done: 1, failed: 0, pdf },
  ];
  const files: Reply = [
    200,
    {
      expiresAt: "2026-12-27T01:05:00.000Z",
      pdf: {
        url: "https://signed.test/class.pdf",
        fileName: "class-certificates.pdf",
        bytes: 1_572_864,
      },
      images: [
        {
          url: "https://signed.test/a.png",
          fileName: "Mai-T.png",
          bytes: 204_800,
        },
      ],
    },
  ];

  test("lists each file of an issued class with its size and expiry", async () => {
    issueRoutes([ISSUED], { [JOB]: status("ready"), [FILES]: files });
    await show(CLASS_PATH);

    const pdf = await screen.findByRole("link", {
      name: "class-certificates.pdf",
    });
    expect(pdf.getAttribute("href")).toBe("https://signed.test/class.pdf");
    const list = pdf.closest("ul")!;
    expect(within(list).getByText(/1\.5 MB/)).toBeTruthy();
    expect(within(list).getByText(/200 KB/)).toBeTruthy();
    const time = new Date("2026-12-27T01:05:00.000Z").toLocaleTimeString(
      "en-AU",
      { hour: "numeric", minute: "2-digit" },
    );
    expect(
      screen.getByText(`These links stop working at ${time}.`, {
        exact: false,
      }),
    ).toBeTruthy();
  });

  test("asks for new links on request", async () => {
    const { fetch } = issueRoutes([ISSUED], {
      [JOB]: status("ready"),
      [FILES]: files,
    });
    const asked = () =>
      fetch.mock.calls.filter(([url]) => url.endsWith("/downloads")).length;
    await show(CLASS_PATH);

    fireEvent.click(
      await screen.findByRole("button", { name: "Get new links" }),
    );

    await vi.waitFor(() => expect(asked()).toBe(2));
  });

  test("keeps checking until the class PDF is made", async () => {
    const { routes } = issueRoutes([CONFIRMED], {
      [ISSUE]: [202, { jobId: "j-1", total: 1 }],
      [JOB]: status("waiting"),
      [FILES]: files,
    });
    await issueWithConsent();
    expect(screen.getByText("Preparing the class PDF…")).toBeTruthy();

    routes[JOB] = status("ready");
    await wait(3000);

    expect(screen.queryByText("Preparing the class PDF…")).toBeNull();
    expect(
      screen.getByRole("link", { name: "class-certificates.pdf" }),
    ).toBeTruthy();
  });

  test("says when the class PDF could not be made", async () => {
    issueRoutes([ISSUED], { [JOB]: status("failed"), [FILES]: files });
    await show(CLASS_PATH);

    expect(await screen.findByText(/class PDF could not be made/)).toBeTruthy();
  });

  test("stays on screen when a new row is not yet confirmed", async () => {
    issueRoutes(
      [ISSUED, { ...CONFIRMED, id: "s-2", confirmation: undefined }],
      { [JOB]: status("ready"), [FILES]: files },
    );
    await show(CLASS_PATH);

    expect(await screen.findByRole("link", { name: "Mai-T.png" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Issue certificates" }),
    ).toBeNull();
  });
});
