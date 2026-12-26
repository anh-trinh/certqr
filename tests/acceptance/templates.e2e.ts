import {
  ACTIVE,
  HOSTILE,
} from "../../services/api/src/templates/domain/hostile-corpus.ts";
import { expect, test, type Call } from "./fixtures.ts";
import { allowCopying, heading, openInApp, tabTo } from "./pages.ts";
import {
  expectRefused,
  saveTemplate,
  sharedWorkspace,
  type Finding,
  type LibraryTemplate,
  type Version,
} from "./workspace.ts";

const LONGEST_NAME = "Alexandria Montgomery-Fitzwill";
const MAX_WARM_MS = 5000;
const WARM_RUNS = 3;
const REMOVALS = [
  "removed-content",
  "removed-external-resource",
  "unknown-font",
];

const LIBRARY_IDS = ["space", "jungle", "pixel"];

async function libraryTemplate(
  call: Call,
  id: string,
): Promise<LibraryTemplate> {
  const read = await call<LibraryTemplate>("GET", `/library/${id}`);
  expect(read.status).toBe(200);
  return read.body;
}

test("lists the library", { tag: "@M2.1" }, async ({ as }) => {
  const owner = await as("owner-a");
  const list = await owner<{ items: { id: string }[] }>("GET", "/library");
  expect(list.status).toBe(200);
  expect(list.body.items.map(({ id }) => id).sort()).toEqual(
    [...LIBRARY_IDS].sort(),
  );
  for (const id of LIBRARY_IDS) {
    expect((await libraryTemplate(owner, id)).html).toContain(
      "{{student_name}}",
    );
  }
});

test(
  "M2-04 keeps a saved version unchanged by the next one",
  { tag: "@M2.1" },
  async ({ as }) => {
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    const root = `/workspaces/${workspaceId}/templates`;
    const { html } = await libraryTemplate(owner, "space");
    const { id } = await saveTemplate(owner, workspaceId, {
      name: "Two versions",
      html,
    });
    const first = await owner<Version>("GET", `${root}/${id}/versions/1`);
    expect(first.status).toBe(200);

    const second = await owner<{ version: number }>(
      "POST",
      `${root}/${id}/versions`,
      { name: "Two versions", html: "<p>{{student_name}}</p>" },
    );
    expect(second.status).toBe(201);
    expect(second.body.version).toBe(2);

    const again = await owner<Version>("GET", `${root}/${id}/versions/1`);
    expect(again.body).toEqual(first.body);
    const changed = await owner<Version>("GET", `${root}/${id}/versions/2`);
    expect(changed.body.hash).not.toBe(first.body.hash);
  },
);

test(
  "lets an issuer read a template but not save one",
  { tag: "@M2.1" },
  async ({ as }) => {
    const [owner, issuer] = [await as("owner-a"), await as("issuer-b")];
    const workspaceId = await sharedWorkspace(owner, issuer);
    const root = `/workspaces/${workspaceId}/templates`;
    const draft = { name: "Issuer", html: "<p>{{student_name}}</p>" };
    const { id } = await saveTemplate(owner, workspaceId, draft);

    expect((await issuer("GET", `${root}/${id}/versions/1`)).status).toBe(200);
    expectRefused(await issuer("POST", root, draft), 403);
    expectRefused(await issuer("POST", `${root}/${id}/versions`, draft), 403);
  },
);

test(
  "disarms every hostile template and says what to fix",
  { tag: "@M2.2" },
  async ({ as }) => {
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    for (const [name, html] of HOSTILE) {
      await test.step(name, async () => {
        const checked = await owner<{ html: string; findings: Finding[] }>(
          "POST",
          `/workspaces/${workspaceId}/templates/check`,
          { html },
        );
        expect(checked.status).toBe(200);
        expect(checked.body.html).not.toMatch(ACTIVE);
        const removals = checked.body.findings.filter(({ code }) =>
          REMOVALS.includes(code),
        );
        expect(removals).not.toHaveLength(0);
        for (const { fix } of removals) expect(fix).toBeTruthy();
      });
    }
  },
);

for (const libraryId of LIBRARY_IDS) {
  test(
    `draws the ${libraryId} template with a 30-character name in time`,
    { tag: "@M2.4" },
    async ({ as, request }) => {
      const owner = await as("owner-a");
      const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
      const { name, html } = await libraryTemplate(owner, libraryId);
      const { id } = await saveTemplate(owner, workspaceId, { name, html });
      const draw = async () => {
        const start = performance.now();
        const drawn = await owner<{ url: string }>(
          "POST",
          `/workspaces/${workspaceId}/templates/${id}/versions/1/preview`,
          { longName: LONGEST_NAME },
        );
        expect(drawn.status).toBe(200);
        const image = await request.get(drawn.body.url);
        expect(image.status()).toBe(200);
        expect(image.headers()["content-type"]).toBe("image/png");
        return Math.round(performance.now() - start);
      };

      const cold = await draw();
      const warm: number[] = [];
      for (let run = 0; run < WARM_RUNS; run += 1) warm.push(await draw());
      test.info().annotations.push({
        type: "measured",
        description: `${libraryId}: first ${String(cold)} ms, then ${warm.join(", ")} ms`,
      });
      expect(Math.max(...warm)).toBeLessThanOrEqual(MAX_WARM_MS);
    },
  );
}

test(
  "U-01 U-02 copies the prompt and the fix-it prompt with the keyboard",
  { tag: "@M2.5" },
  async ({ as, page, signIn }) => {
    const id = await sharedWorkspace(await as("owner-a"), await as("issuer-b"));
    await allowCopying(page);
    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${id}/templates`);
    await expect(heading(page, "Templates")).toBeVisible();

    const builder = page.getByRole("region", {
      name: "Ask an AI tool for a design",
    });
    const checker = page.getByRole("region", {
      name: "Check what the AI tool made",
    });
    const box = checker.getByLabel("HTML from your AI tool");
    // Pasting proves what the clipboard holds, in every browser.
    const pasted = async () => {
      await tabTo(page, box);
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("ControlOrMeta+V");
      return box;
    };

    await tabTo(page, builder.getByLabel("Theme"));
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("friendly robots");
    const prompt = await builder
      .getByLabel("Prompt for your AI tool")
      .inputValue();
    expect(prompt).toContain("friendly robots");
    await tabTo(page, builder.getByRole("button", { name: "Copy prompt" }));
    await page.keyboard.press("Enter");
    await expect(
      builder.getByText("Copied. Paste it into your AI tool."),
    ).toBeVisible();
    await expect(await pasted()).toHaveValue(prompt);

    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("<p>No name and no code</p>");
    await tabTo(page, checker.getByRole("button", { name: "Check HTML" }));
    await page.keyboard.press("Enter");
    await expect(checker.getByText(/problems found\.$/)).toBeVisible();
    await tabTo(page, checker.getByRole("button", { name: "Ask AI to fix" }));
    await page.keyboard.press("Enter");
    const fix = await checker
      .getByLabel("Fix-it prompt for your AI tool")
      .inputValue();
    expect(fix).toContain("No name and no code");
    await tabTo(page, checker.getByRole("button", { name: "Copy prompt" }));
    await page.keyboard.press("Enter");
    await expect(
      checker.getByText("Copied. Paste it into your AI tool."),
    ).toBeVisible();
    await expect(await pasted()).toHaveValue(fix);
  },
);
