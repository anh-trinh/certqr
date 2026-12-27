import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApp, type Reply } from "./mocks.ts";

// wcag22aa turns on target-size, which axe leaves off by default.
const TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

async function expectNoViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(TAGS)
    .analyze();
  const found = violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(", ")}`,
  );
  expect(found).toEqual([]);
}

const click = (page: Page, name: string) =>
  page.getByRole("button", { name }).click();

// Signing in lands on the workspaces page, or on a waiting invite.
async function signIn(
  page: Page,
  replies: Record<string, Reply | null> = {},
  path = "/",
): Promise<void> {
  await mockApp(page, replies);
  await page.goto(path);
  await click(page, "Sign in with Google");
}

async function openWorkspace(
  page: Page,
  replies: Record<string, Reply | null> = {},
): Promise<void> {
  await signIn(page, replies);
  await page.getByLabel("Workspace name").fill("Robot Club");
  await click(page, "Create workspace");
}

const shows = (page: Page, text: string) =>
  expect(page.getByText(text)).toBeVisible();

test("sign-in page", async ({ page }) => {
  await mockApp(page);
  await page.goto("/");
  await expect(page.getByRole("button")).toBeVisible();

  await expectNoViolations(page);
});

test("workspaces: empty, invalid name, then one", async ({ page }) => {
  await signIn(page);
  await shows(page, "You do not have a workspace yet. Create one below.");
  await expectNoViolations(page);

  await click(page, "Create workspace");
  await shows(page, "Enter a name for the workspace.");
  await expectNoViolations(page);

  await page.getByLabel("Workspace name").fill("Robot Club");
  await click(page, "Create workspace");
  await page.getByRole("link", { name: "All workspaces" }).click();
  await expect(page.getByRole("link", { name: "Robot Club" })).toBeVisible();
  await expectNoViolations(page);
});

test("workspaces: loading", async ({ page }) => {
  await signIn(page, { "GET /api/workspaces": null });
  await shows(page, "Loading your workspaces…");

  await expectNoViolations(page);
});

test("workspaces: failed", async ({ page }) => {
  await signIn(page, { "GET /api/workspaces": [500] });
  await expect(page.getByRole("alert")).toBeVisible();

  await expectNoViolations(page);
});

test("workspace: members, invalid email, then a link", async ({ page }) => {
  await openWorkspace(page);
  await expect(page.getByRole("table", { name: "Members" })).toBeVisible();
  await expectNoViolations(page);

  await click(page, "Create invite link");
  await expect(page.getByLabel("Email address")).toBeFocused();
  await expectNoViolations(page);

  await page.getByLabel("Email address").fill("new.person@example.test");
  await click(page, "Create invite link");
  await expect(page.getByLabel("Invite link")).toBeVisible();
  await expectNoViolations(page);
});

test("workspace: not available", async ({ page }) => {
  await openWorkspace(page, { "GET /api/workspaces/ws-1": [404] });
  await shows(page, "This workspace is not available.");

  await expectNoViolations(page);
});

test("templates: pick, quick preview, save, then exact preview", async ({
  page,
}) => {
  // A tiny PNG, so the exact preview has a picture to show.
  await page.route("**/preview.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
        "base64",
      ),
    }),
  );
  await openWorkspace(page);
  await page.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByLabel("Template")).toBeVisible();
  await expectNoViolations(page);

  await page.getByLabel("Template").selectOption({ label: "Space explorer" });
  const frame = page.getByTitle("Quick preview of Space explorer");
  await expect(frame).toHaveAttribute("sandbox", "");
  await expectNoViolations(page);

  await click(page, "Save to workspace");
  await click(page, "Exact preview");
  await expect(
    page.getByRole("img", { name: /Exact preview of/ }),
  ).toBeVisible();
  await expectNoViolations(page);
});

test("templates: failed", async ({ page }) => {
  await openWorkspace(page, { "GET /api/library": [500] });
  await page.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await expectNoViolations(page);
});

const CLASS_REPLIES: Record<string, Reply> = {
  "GET /api/workspaces/ws-1/classes": [
    200,
    {
      items: [
        {
          id: "c-1",
          name: "Scratch Basics",
          teacherName: "Ms Kim",
          issueDate: "2026-03-14",
        },
      ],
    },
  ],
  "GET /api/workspaces/ws-1/templates": [
    200,
    { items: [{ id: "t-1", name: "Space", versions: [{ version: 1 }] }] },
  ],
  "GET /api/workspaces/ws-1/classes/c-1": [
    200,
    {
      id: "c-1",
      name: "Scratch Basics",
      teacherName: "Ms Kim",
      issueDate: "2026-03-14",
    },
  ],
  "GET /api/workspaces/ws-1/classes/c-1/students": [200, { items: [] }],
};

test("classes: list, create form and its errors", async ({ page }) => {
  await openWorkspace(page, CLASS_REPLIES);
  await page.getByRole("link", { name: "Classes" }).click();
  await expect(page.getByLabel("Course name")).toBeVisible();
  await expectNoViolations(page);

  await click(page, "Create class");
  await shows(page, "Enter a course name.");
  await expectNoViolations(page);
});

test("classes: paste, preview and line errors", async ({ page }) => {
  await openWorkspace(page, CLASS_REPLIES);
  await page.getByRole("link", { name: "Classes" }).click();
  await page.getByRole("link", { name: "Scratch Basics" }).click();
  const box = page.getByLabel("Students from your spreadsheet");
  await box.fill(
    "Mai\tTran\thttps://scratch.mit.edu/projects/1/\tCat Game\nBao\tPham\tnot-a-link",
  );
  await expect(page.getByText(/Line 2:/)).toBeVisible();
  await expectNoViolations(page);

  await box.fill("Bao\tPham\tnot-a-link\tDog Maze");
  await click(page, "Save students");
  await expect(box).toBeFocused();
});

const INVITE = "/invite#token=fake-invite-token";

test("invite: ready, then accepted", async ({ page }) => {
  await signIn(page, {}, INVITE);
  await expect(
    page.getByRole("button", { name: "Accept invite" }),
  ).toBeVisible();
  await expectNoViolations(page);

  await click(page, "Accept invite");
  await shows(page, "You joined the workspace.");
  await expectNoViolations(page);
});

test("invite: refused", async ({ page }) => {
  await signIn(page, { "POST /api/invites/accept": [404] }, INVITE);
  await click(page, "Accept invite");
  await expect(page.getByRole("alert")).toBeVisible();

  await expectNoViolations(page);
});
