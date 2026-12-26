import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import type { AccountName } from "./accounts.ts";
import { expect, test, type Call } from "./fixtures.ts";
import { expectFitsPhone, heading, openInApp } from "./pages.ts";
import {
  expectRefused,
  saveTemplate,
  sharedWorkspace,
  type Version,
} from "./workspace.ts";

// The M2 cases that no card's own spec covers. The other IDs are in the test
// names of those specs, and docs/testing/manual has the steps of each case.
const card = { tag: "@M2" };

const LONGEST_NAME = "Alexandria Montgomery-Fitzwill";
const PREVIEW_MS = 5000;
const EXACT_MS = 30_000;
const MAX_HTML = 300 * 1024;
const FIXTURES = new URL(
  "../../docs/testing/manual/fixtures/m2/",
  import.meta.url,
);

const htmlOf = (name: string) =>
  readFile(new URL(`${name}.html`, FIXTURES), "utf8");

// This project's types have no DOM: these are the parts the tests read.
interface Picture {
  naturalWidth: number;
}

interface TextBox {
  scrollWidth: number;
  clientWidth: number;
  ownerDocument: {
    createRange(): {
      selectNodeContents(node: unknown): void;
      getClientRects(): Iterable<{ top: number }>;
    };
  };
}

// Runs in the page.
function layoutOf(box: TextBox): { lines: number; cut: boolean } {
  const range = box.ownerDocument.createRange();
  range.selectNodeContents(box);
  const tops = [...range.getClientRects()].map(({ top }) => Math.round(top));
  return {
    lines: new Set(tops).size,
    cut: box.scrollWidth > box.clientWidth,
  };
}

type SignIn = (page: Page, name: AccountName) => Promise<void>;
type As = (name: AccountName) => Promise<Call>;

async function openTemplates(
  page: Page,
  signIn: SignIn,
  as: As,
  user: AccountName = "owner-a",
): Promise<string> {
  const id = await sharedWorkspace(await as("owner-a"), await as("issuer-b"));
  await signIn(page, user);
  await openInApp(page, `/workspaces/${id}/templates`);
  await expect(heading(page, "Templates")).toBeVisible();
  await picker(page).selectOption("library:space");
  return id;
}

const picker = (page: Page): Locator =>
  page.getByLabel("Template", { exact: true });

const nameField = (page: Page): Locator =>
  page.getByLabel("Longest name in the class");

const quickPreview = (page: Page): Locator =>
  page.locator('iframe[title^="Quick preview of"]');

async function checkHtml(page: Page, html: string): Promise<Locator> {
  const checker = page.getByRole("region", {
    name: "Check what the AI tool made",
  });
  await checker.getByLabel("HTML from your AI tool").fill(html);
  await checker.getByRole("button", { name: "Check HTML" }).click();
  return checker;
}

async function drawExact(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Exact preview" }).click();
  await expect(page.getByText("Exact preview ready.")).toBeVisible({
    timeout: EXACT_MS,
  });
  const image = page.getByRole("img", { name: /^Exact preview of/ });
  await expect
    .poll(() => image.evaluate((image: Picture) => image.naturalWidth))
    .toBeGreaterThan(0);
}

test(
  "M2-01 M2-02 S-02 previews each library template with a name on one line",
  card,
  async ({ as, page, signIn }) => {
    await openTemplates(page, signIn, as);
    for (const id of ["space", "jungle", "pixel"]) {
      await picker(page).selectOption(`library:${id}`);
      for (const name of [LONGEST_NAME, "A"]) {
        await nameField(page).fill(name);
        const shown = quickPreview(page)
          .contentFrame()
          .locator("[data-fit]")
          .filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });
        await expect(shown).toBeVisible({ timeout: PREVIEW_MS });
        await expect
          .poll(() => shown.evaluate(layoutOf))
          .toEqual({ lines: 1, cut: false });
      }
    }
    await expect(quickPreview(page)).toHaveAttribute("sandbox", "");
  },
);

test("M2-03 saves and draws a template", card, async ({ as, page, signIn }) => {
  const id = await openTemplates(page, signIn, as);
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/templates") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Save to workspace" }).click();
  const made = (await (await saved).json()) as { id: string };
  await drawExact(page);

  await page.reload();
  await signIn(page, "owner-a");
  await openInApp(page, `/workspaces/${id}/templates`);
  await picker(page).selectOption(`saved:${made.id}:1`);
  await expect(quickPreview(page)).toBeVisible();
});

const CHECKS: [id: string, fixture: string, messages: string[]][] = [
  [
    "M2-06",
    "script-font-no-qr",
    [
      "Content that is not allowed was removed.",
      "Something loaded from another site and was removed.",
      "The QR code is missing.",
    ],
  ],
  ["M2-07", "missing-a4", ["The page is not set to A4."]],
  [
    "M2-08",
    "unknown-field",
    ["A field is used that this app does not have. (favourite_colour)"],
  ],
  ["M2-09", "no-student-name", ["The student name is missing."]],
  [
    "M2-10",
    "no-data-fit",
    ["The student name cannot shrink to fit a long name."],
  ],
  ["M2-11", "qr-too-small", ["The QR code is too small to scan."]],
];

test(
  "M2-05 to M2-11 names each problem of a pasted template",
  card,
  async ({ as, page, signIn }) => {
    await openTemplates(page, signIn, as);
    const clean = await checkHtml(page, await htmlOf("clean"));
    await expect(clean.getByText("No problems found.")).toBeVisible();
    await expect(
      clean.getByRole("button", { name: "Ask AI to fix" }),
    ).toBeHidden();

    for (const [id, fixture, messages] of CHECKS) {
      await test.step(`${id} ${fixture}`, async () => {
        const checker = await checkHtml(page, await htmlOf(fixture));
        for (const message of messages) {
          await expect(
            checker.getByRole("listitem").filter({ hasText: message }).first(),
          ).toBeVisible();
        }
        await expect(
          checker.getByRole("button", { name: "Ask AI to fix" }),
        ).toBeVisible();
      });
    }
  },
);

test(
  "M2-12 writes a fix-it prompt without the unsafe parts",
  card,
  async ({ as, page, signIn }) => {
    await openTemplates(page, signIn, as);
    const checker = await checkHtml(page, await htmlOf("script-font-no-qr"));
    await checker.getByRole("button", { name: "Ask AI to fix" }).click();
    const prompt = checker.getByLabel("Fix-it prompt for your AI tool");
    for (const finding of [
      "removed-external-resource",
      "removed-content (script)",
      "unknown-font (Lobster)",
      "missing-qr-code",
    ]) {
      expect(await prompt.inputValue()).toContain(finding);
    }
    await expect(prompt).toHaveValue(/\{\{student_name\}\}/);
    await expect(prompt).not.toHaveValue(/<script|<link|https?:\/\//i);

    await checkHtml(page, await htmlOf("clean"));
    await expect(checker.getByText("No problems found.")).toBeVisible();
  },
);

test(
  "N-01 S-03 refuses more than 300 KB",
  card,
  async ({ as, page, signIn }) => {
    const id = await openTemplates(page, signIn, as);
    const html = `<p>${"a".repeat(400 * 1024)}</p>`;
    const owner = await as("owner-a");
    expectRefused(
      await owner("POST", `/workspaces/${id}/templates/check`, { html }),
      413,
    );
    await expect(page.getByLabel("HTML from your AI tool")).toHaveAttribute(
      "maxlength",
      String(MAX_HTML),
    );
  },
);

test("N-02 stores only the safe part", card, async ({ as }) => {
  const owner = await as("owner-a");
  const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
  const { id } = await saveTemplate(owner, workspaceId, {
    name: "Sanitised",
    html: "<script>alert(1)</script><link rel=stylesheet href=https://fonts.googleapis.com/css2?family=Lobster><p>{{student_name}}</p>",
  });
  const stored = await owner<Version>(
    "GET",
    `/workspaces/${workspaceId}/templates/${id}/versions/1`,
  );
  expect(stored.body.html).toContain("{{student_name}}");
  expect(stored.body.html).not.toMatch(/<script|<link|fonts\.googleapis\.com/i);
});

test(
  "N-03 S-03 shows an issuer no way to save",
  card,
  async ({ as, page, signIn }) => {
    await openTemplates(page, signIn, as, "issuer-b");
    await expect(
      page.getByText(
        "Only owners and editors can save templates or draw exact previews.",
      ),
    ).toBeVisible();
    await expect(quickPreview(page)).toBeVisible();
    await expect(page.getByLabel("HTML from your AI tool")).toBeHidden();
    await expect(
      page.getByRole("button", { name: /Save to workspace|Exact preview/ }),
    ).toBeHidden();
  },
);

test(
  "N-04 draws a template that asks for other addresses",
  card,
  async ({ as, page, signIn }) => {
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    const { id } = await saveTemplate(owner, workspaceId, {
      name: "Other addresses",
      html: await htmlOf("hostile-ssrf"),
    });
    const stored = await owner<Version>(
      "GET",
      `/workspaces/${workspaceId}/templates/${id}/versions/1`,
    );
    expect(stored.body.html).not.toMatch(
      /169\.254\.169\.254|example\.invalid|file:/i,
    );
    await openTemplates(page, signIn, as);
    await picker(page).selectOption(`saved:${id}:1`);
    await drawExact(page);
  },
);

test(
  "S-01 shows a script in a name as text",
  card,
  async ({ as, page, signIn }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    await openTemplates(page, signIn, as);
    const name = "<img src=x onerror=alert(1)>";
    await nameField(page).fill(name);
    const frame = quickPreview(page).contentFrame();
    await expect(frame.getByText(name, { exact: true })).toBeVisible();
    await expect(frame.locator('img[src="x"]')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  },
);

test(
  "U-04 fits the templates page on a phone",
  card,
  async ({ as, page, signIn }) => {
    await openTemplates(page, signIn, as);
    await expect(quickPreview(page)).toBeVisible();
    await expectFitsPhone(page);
  },
);
