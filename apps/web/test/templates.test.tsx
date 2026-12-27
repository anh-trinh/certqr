// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/app.tsx";
import { fakeUser, testManager } from "./fixtures.ts";

const WS = "/api/workspaces/ws-1";
const LONG_NAME = "Alexandria Montgomery-Fitzwill";
const LIBRARY = {
  items: [
    { id: "space", name: "Space explorer" },
    { id: "jungle", name: "Jungle trail" },
  ],
};
const SAVED = {
  items: [
    {
      id: "tpl-1",
      name: "Robot night",
      versions: [
        { version: 1, hash: "a", createdAt: "2026-01-01T00:00:00.000Z" },
        { version: 2, hash: "b", createdAt: "2026-01-02T00:00:00.000Z" },
      ],
    },
  ],
};
const HTML = "<style>p{color:red}</style><p>{{student_name}}</p>{{org_logo}}";
const PREVIEW_URL = "https://files.example.test/previews/p1.png?signed";

type Reply = [status: number, body?: unknown];

afterEach(() => {
  cleanup();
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

function page(extra: Record<string, Reply[]> = {}, role = "editor") {
  return api({
    [`GET ${WS}`]: [[200, { id: "ws-1", name: "Robot Club", role }]],
    "GET /api/library": [[200, LIBRARY]],
    [`GET ${WS}/templates`]: [[200, SAVED]],
    "GET /api/library/space": [
      [200, { id: "space", name: "Space explorer", html: HTML, fields: [] }],
    ],
    [`GET ${WS}/templates/tpl-1/versions/2`]: [
      [200, { id: "tpl-1", version: 2, name: "Robot night", html: HTML }],
    ],
    ...extra,
  });
}

async function show(path = "/workspaces/ws-1/templates") {
  const manager = testManager();
  await manager.storeUser(fakeUser());
  render(
    <MemoryRouter initialEntries={[path]}>
      <App manager={manager} signInFailed={false} />
    </MemoryRouter>,
  );
}

const choose = async (name: string) =>
  fireEvent.change(await screen.findByLabelText("Template"), {
    target: { value: name },
  });
const click = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const frame = async () =>
  (await screen.findByTitle(/^Quick preview/)) as HTMLIFrameElement;
const posts = (fetch: ReturnType<typeof api>) =>
  fetch.mock.calls.filter(([, init]) => init?.method === "POST");

describe("the template picker", () => {
  test("offers the library and this workspace's saved templates", async () => {
    page();
    await show();

    const picker = await screen.findByLabelText("Template");

    expect(
      [...picker.querySelectorAll("option")].map(
        (option) => option.textContent,
      ),
    ).toEqual([
      "Choose a template",
      "Space explorer",
      "Jungle trail",
      "Robot night (version 2)",
    ]);
  });

  test("asks to try again when the library does not load, then loads it", async () => {
    page({ "GET /api/library": [[500], [200, LIBRARY]] });
    await show();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong",
    );

    await click("Try again");

    expect(await screen.findByLabelText("Template")).toBeDefined();
  });

  test.each(["GET /api/library", `GET ${WS}/templates`])(
    "says so when %s is not found, not nothing",
    async (route) => {
      page({ [route]: [[404]] });
      await show();

      expect(await screen.findByRole("alert")).toBeDefined();
      expect(screen.queryByLabelText("Template")).toBeNull();
    },
  );
});

describe("the quick preview", () => {
  test("is a frame with an empty sandbox, so it may run nothing", async () => {
    page();
    await show();
    await choose("library:space");

    const preview = await frame();

    // An empty value: no allow-scripts and no allow-same-origin (T05).
    expect(preview.getAttribute("sandbox")).toBe("");
    expect(preview.hasAttribute("allow")).toBe(false);
  });

  test("fills the template with a 30-character name to start with", async () => {
    page();
    await show();
    await choose("library:space");

    const preview = await frame();

    expect([...LONG_NAME]).toHaveLength(30);
    expect(preview.getAttribute("srcdoc")).toContain(`<p>${LONG_NAME}</p>`);
    expect(preview.getAttribute("srcdoc")).not.toContain("{{");
  });

  test("shows a name as text, never as markup", async () => {
    page();
    await show();
    await choose("library:space");
    await frame();

    fireEvent.change(
      await screen.findByLabelText("Longest name in the class"),
      {
        target: { value: "<img src=x onerror=alert(1)>" },
      },
    );

    await waitFor(async () => {
      const srcdoc = (await frame()).getAttribute("srcdoc");
      expect(srcdoc).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(srcdoc).not.toContain("<img src=x");
    });
  });

  test("says that fonts and fitting may differ", async () => {
    page();
    await show();
    await choose("library:space");
    await frame();

    expect(
      await screen.findByText(/fonts and fitting may differ/i),
    ).toBeDefined();
  });

  test("answers a template that is gone with a message", async () => {
    page({ "GET /api/library/space": [[404]] });
    await show();
    await choose("library:space");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "not available",
    );
  });
});

describe("the exact preview of a saved template", () => {
  test("renders it with the name and shows the picture", async () => {
    const fetch = page({
      [`POST ${WS}/templates/tpl-1/versions/2/preview`]: [
        [200, { url: PREVIEW_URL, expiresInSeconds: 300 }],
      ],
    });
    await show();
    await choose("saved:tpl-1:2");
    await frame();

    await click("Exact preview");

    const picture = (await screen.findByRole("img")) as HTMLImageElement;
    expect(picture.getAttribute("src")).toBe(PREVIEW_URL);
    expect(picture.getAttribute("alt")).toContain(LONG_NAME);
    const [, init] = posts(fetch)[0]!;
    expect(JSON.parse(init!.body as string)).toEqual({ longName: LONG_NAME });
  });

  test("says it is drawing, since the first one can be slow", async () => {
    let finish: (reply: Response) => void = () => undefined;
    const fetch = page();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => (finish = resolve))
        : answer(url, init),
    );
    await show();
    await choose("saved:tpl-1:2");
    await frame();

    await click("Exact preview");

    expect((await screen.findByRole("status")).textContent).toContain(
      "Drawing the exact preview",
    );
    finish(
      new Response(JSON.stringify({ url: PREVIEW_URL, expiresInSeconds: 300 })),
    );
    await screen.findByRole("img");
  });

  test("drops the picture when the name changes, so it never goes stale", async () => {
    page({
      [`POST ${WS}/templates/tpl-1/versions/2/preview`]: [
        [200, { url: PREVIEW_URL, expiresInSeconds: 300 }],
      ],
    });
    await show();
    await choose("saved:tpl-1:2");
    await frame();
    await click("Exact preview");
    await screen.findByRole("img");

    fireEvent.change(
      await screen.findByLabelText("Longest name in the class"),
      {
        target: { value: "Zed" },
      },
    );

    expect(screen.queryByRole("img")).toBeNull();
  });

  test("shows an error and tries again on request", async () => {
    const fetch = page({
      [`POST ${WS}/templates/tpl-1/versions/2/preview`]: [
        [500],
        [200, { url: PREVIEW_URL, expiresInSeconds: 300 }],
      ],
    });
    await show();
    await choose("saved:tpl-1:2");
    await frame();

    await click("Exact preview");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong",
    );
    await click("Try again");

    await screen.findByRole("img");
    expect(posts(fetch)).toHaveLength(2);
  });
});

describe("the exact preview, as a person using it feels it", () => {
  const SAVED_PREVIEW = `POST ${WS}/templates/tpl-1/versions/2/preview`;

  test("keeps one button through the draw, and says when it is done", async () => {
    let finish: (reply: Response) => void = () => undefined;
    const fetch = page();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => (finish = resolve))
        : answer(url, init),
    );
    await show();
    await choose("saved:tpl-1:2");
    await frame();
    const button = await screen.findByRole("button", { name: "Exact preview" });
    button.focus();

    fireEvent.click(button);

    // The same element, so focus is not lost while the picture is drawn.
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(button);
    finish(
      new Response(JSON.stringify({ url: PREVIEW_URL, expiresInSeconds: 300 })),
    );
    await screen.findByRole("img");
    expect(screen.getByRole("status").textContent).toBe("Exact preview ready.");
    expect(document.activeElement).toBe(button);
    expect(button.textContent).toBe("Draw again");
  });

  test("draws again on request, and when the link has expired", async () => {
    const fetch = page({
      [SAVED_PREVIEW]: [
        [200, { url: PREVIEW_URL, expiresInSeconds: 300 }],
        [200, { url: `${PREVIEW_URL}2`, expiresInSeconds: 300 }],
      ],
    });
    await show();
    await choose("saved:tpl-1:2");
    await frame();
    await click("Exact preview");
    const picture = await screen.findByRole("img");

    fireEvent.error(picture);
    await click("Try again");

    await waitFor(() =>
      expect(screen.getByRole("img").getAttribute("src")).toBe(
        `${PREVIEW_URL}2`,
      ),
    );
    expect(posts(fetch)).toHaveLength(2);
  });

  test("never shows a picture for an old name when the reply comes late", async () => {
    let finish: (reply: Response) => void = () => undefined;
    const fetch = page();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => (finish = resolve))
        : answer(url, init),
    );
    await show();
    await choose("saved:tpl-1:2");
    await frame();
    await click("Exact preview");

    fireEvent.change(
      await screen.findByLabelText("Longest name in the class"),
      { target: { value: "Zed" } },
    );
    await act(async () => {
      finish(
        new Response(
          JSON.stringify({ url: PREVIEW_URL, expiresInSeconds: 300 }),
        ),
      );
    });

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("button", { name: "Exact preview" })).toBeDefined();
  });
});

describe("the exact preview of a library template", () => {
  test("saves it to the workspace first, then renders that version", async () => {
    const fetch = page({
      [`POST ${WS}/templates`]: [[201, { id: "tpl-9", version: 1 }]],
      [`POST ${WS}/templates/tpl-9/versions/1/preview`]: [
        [200, { url: PREVIEW_URL, expiresInSeconds: 300 }],
      ],
    });
    await show();
    await choose("library:space");
    await frame();
    expect(screen.queryByRole("button", { name: "Exact preview" })).toBeNull();

    await click("Save to workspace");
    await click("Exact preview");

    await screen.findByRole("img");
    const [save, preview] = posts(fetch);
    expect(save![0]).toBe(`${WS}/templates`);
    expect(JSON.parse(save![1]!.body as string)).toEqual({
      name: "Space explorer",
      html: HTML,
    });
    expect(preview![0]).toBe(`${WS}/templates/tpl-9/versions/1/preview`);
  });

  test("keeps the button when the save fails", async () => {
    page({ [`POST ${WS}/templates`]: [[500]] });
    await show();
    await choose("library:space");
    await frame();

    await click("Save to workspace");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong",
    );
    expect(
      screen.getByRole("button", { name: "Save to workspace" }),
    ).toBeDefined();
  });

  test("saves once however many times the button is pressed", async () => {
    let finish: (reply: Response) => void = () => undefined;
    const fetch = page();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => (finish = resolve))
        : answer(url, init),
    );
    await show();
    await choose("library:space");
    await frame();
    const button = await screen.findByRole("button", {
      name: "Save to workspace",
    });

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(posts(fetch)).toHaveLength(1);
    finish(
      new Response(JSON.stringify({ id: "tpl-9", version: 1 }), {
        status: 201,
      }),
    );
    await screen.findByRole("button", { name: "Exact preview" });
  });

  test("moves focus to the exact preview once it is saved", async () => {
    page({ [`POST ${WS}/templates`]: [[201, { id: "tpl-9", version: 1 }]] });
    await show();
    await choose("library:space");
    await frame();

    await click("Save to workspace");

    const button = await screen.findByRole("button", { name: "Exact preview" });
    expect(document.activeElement).toBe(button);
  });

  test("remembers the save when the person looks at another template and back", async () => {
    const fetch = page({
      [`POST ${WS}/templates`]: [[201, { id: "tpl-9", version: 1 }]],
    });
    await show();
    await choose("library:space");
    await frame();
    await click("Save to workspace");
    await screen.findByRole("button", { name: "Exact preview" });

    await choose("saved:tpl-1:2");
    await frame();
    await choose("library:space");

    expect(
      await screen.findByRole("button", { name: "Exact preview" }),
    ).toBeDefined();
    expect(
      screen.queryByRole("button", { name: "Save to workspace" }),
    ).toBeNull();
    expect(
      posts(fetch).filter(([url]) => url === `${WS}/templates`),
    ).toHaveLength(1);
  });
});

describe("a member who cannot author", () => {
  test.each(["issuer", "viewer"])(
    "the %s sees the quick preview and no way to save or render",
    async (role) => {
      page({}, role);
      await show();
      await choose("library:space");

      await frame();

      expect(
        screen.queryByRole("button", { name: "Save to workspace" }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Exact preview" }),
      ).toBeNull();
      expect(await screen.findByText(/Only owners and editors/)).toBeDefined();
    },
  );
});

describe("the prompt builder", () => {
  const typeInto = async (label: string, value: string) =>
    fireEvent.change(await screen.findByLabelText(label), {
      target: { value },
    });
  const promptText = async () =>
    (
      (await screen.findByLabelText(
        "Prompt for your AI tool",
      )) as HTMLTextAreaElement
    ).value;

  test("builds the prompt from what the editor types", async () => {
    page();
    await show();

    await typeInto("Theme", "dinosaur detectives");
    await typeInto("Course", "Scratch Level 2");

    const prompt = await promptText();
    expect(prompt).toContain("dinosaur detectives");
    expect(prompt).toContain("Scratch Level 2");
    expect(prompt).toContain("{{student_name}}");
  });

  test("copies the prompt and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    page();
    await show();
    await typeInto("Theme", "space");

    await click("Copy prompt");

    expect(writeText).toHaveBeenCalledWith(await promptText());
    expect(await screen.findByText(/^Copied/)).toBeDefined();
  });

  test("tells the editor to copy by hand when the browser refuses", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    });
    page();
    await show();

    await click("Copy prompt");

    expect(await screen.findByText(/Copying did not work/)).toBeDefined();
  });

  test("forgets that it was copied when the prompt changes", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.resolve() },
    });
    page();
    await show();
    await click("Copy prompt");
    await screen.findByText(/^Copied/);

    await typeInto("Theme", "ocean");

    expect(screen.queryByText(/^Copied/)).toBeNull();
  });

  test.each(["issuer", "viewer"])("is not offered to the %s", async (role) => {
    page({}, role);
    await show();
    await screen.findByLabelText("Template");

    expect(screen.queryByText("Ask an AI tool for a design")).toBeNull();
    expect(screen.queryByLabelText("HTML from your AI tool")).toBeNull();
  });
});

describe("checking what an AI tool made", () => {
  const CHECK = `POST ${WS}/templates/check`;
  const FINDINGS = [
    { code: "missing-qr-code", fix: "add-qr-bottom-right" },
    { code: "unknown-field", fix: "remove-field", detail: "pet_name" },
  ];
  const paste = async (html: string) =>
    fireEvent.change(await screen.findByLabelText("HTML from your AI tool"), {
      target: { value: html },
    });

  test("sends the pasted HTML and lists what is wrong", async () => {
    const fetch = page({
      [CHECK]: [[200, { html: "<p>clean</p>", findings: FINDINGS }]],
    });
    await show();
    await paste("<p>pasted</p>");

    await click("Check HTML");

    expect(await screen.findByText("2 problems found.")).toBeDefined();
    expect(screen.getByText("The QR code is missing.")).toBeDefined();
    expect(screen.getByText(/not have.*\(pet_name\)/)).toBeDefined();
    const [url, init] = posts(fetch)[0]!;
    expect(url).toBe(`${WS}/templates/check`);
    expect(JSON.parse(init!.body as string)).toEqual({ html: "<p>pasted</p>" });
  });

  test("builds a fix-it prompt from the cleaned HTML and the findings", async () => {
    page({ [CHECK]: [[200, { html: "<p>clean</p>", findings: FINDINGS }]] });
    await show();
    await paste("<p>pasted</p>");
    await click("Check HTML");
    await screen.findByText("2 problems found.");

    await click("Ask AI to fix");

    const prompt = (
      (await screen.findByLabelText(
        "Fix-it prompt for your AI tool",
      )) as HTMLTextAreaElement
    ).value;
    expect(prompt).toContain("<p>clean</p>");
    expect(prompt).not.toContain("<p>pasted</p>");
    expect(prompt).toContain("missing-qr-code");
    expect(prompt).toContain("pet_name");
  });

  test("lists two findings with the same code without a key clash", async () => {
    page({
      [CHECK]: [
        [
          200,
          {
            html: "x",
            findings: [
              { code: "unknown-font", fix: "use-house-font" },
              { code: "unknown-font", fix: "use-house-font" },
            ],
          },
        ],
      ],
    });
    await show();
    await paste("<p>pasted</p>");

    await click("Check HTML");

    expect(await screen.findAllByText(/not one of ours/)).toHaveLength(2);
    const complaints = vi
      .mocked(console.error)
      .mock.calls.filter(([message]) => String(message).includes("same key"));
    expect(complaints).toHaveLength(0);
  });

  test("says there is nothing to fix and offers no fix", async () => {
    page({ [CHECK]: [[200, { html: "<p>ok</p>", findings: [] }]] });
    await show();
    await paste("<p>ok</p>");

    await click("Check HTML");

    expect(await screen.findByText("No problems found.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Ask AI to fix" })).toBeNull();
  });

  test("drops the result when the pasted text changes", async () => {
    page({ [CHECK]: [[200, { html: "<p>clean</p>", findings: FINDINGS }]] });
    await show();
    await paste("<p>pasted</p>");
    await click("Check HTML");
    await screen.findByText("2 problems found.");

    await paste("<p>other</p>");

    expect(screen.queryByText("2 problems found.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask AI to fix" })).toBeNull();
  });

  test.each<Reply>([[500], [200, { html: "x" }]])(
    "shows an error when the check fails or the reply is unreadable",
    async (...reply) => {
      page({ [CHECK]: [reply] });
      await show();
      await paste("<p>pasted</p>");

      await click("Check HTML");

      expect((await screen.findByRole("alert")).textContent).toContain(
        "Something went wrong",
      );
    },
  );

  test("checks nothing when the box is empty", async () => {
    const fetch = page();
    await show();

    await click("Check HTML");

    expect(posts(fetch)).toHaveLength(0);
  });

  test("sends one check however many times the button is pressed", async () => {
    let finish: (reply: Response) => void = () => undefined;
    const fetch = page();
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => (finish = resolve))
        : answer(url, init),
    );
    await show();
    await paste("<p>pasted</p>");
    const button = await screen.findByRole("button", { name: "Check HTML" });

    fireEvent.click(button);
    fireEvent.click(button);

    expect(posts(fetch)).toHaveLength(1);
    finish(new Response(JSON.stringify({ html: "x", findings: [] })));
    await screen.findByText("No problems found.");
  });
});

describe("the workspace page", () => {
  test("links to its templates", async () => {
    page({
      [`GET ${WS}/members`]: [[200, { items: [] }]],
    });
    await show("/workspaces/ws-1");

    const link = await screen.findByRole("link", { name: "Templates" });

    expect(link.getAttribute("href")).toBe("/workspaces/ws-1/templates");
  });
});
