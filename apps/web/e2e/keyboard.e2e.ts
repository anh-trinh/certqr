import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockApp } from "./mocks.ts";

// Reaches a control with Tab alone and checks that its focus can be seen.
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 20; presses += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(target).toBeFocused();
  await expect(target).not.toHaveCSS("outline-style", "none");
}

async function press(page: Page, name: string): Promise<void> {
  await tabTo(page, page.getByRole("button", { name }));
  await page.keyboard.press("Enter");
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name });

test("creates, invites and accepts with the keyboard only", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mockApp(page);
  await page.goto("/");

  await press(page, "Sign in with Google");
  await expect(heading(page, "Your workspaces")).toBeFocused();

  await tabTo(page, page.getByLabel("Workspace name"));
  await page.keyboard.type("Robot Club");
  await page.keyboard.press("Enter");
  await expect(heading(page, "Robot Club")).toBeFocused();

  await tabTo(page, page.getByLabel("Email address"));
  await page.keyboard.type("new.person@example.test");
  await tabTo(page, page.getByLabel("Role"));
  await page.keyboard.type("issuer");
  await expect(page.getByLabel("Role")).toHaveValue("issuer");
  await press(page, "Create invite link");
  await expect(page.getByLabel("Invite link")).toBeFocused();

  await press(page, "Copy link");
  await expect(page.getByText("Link copied.")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  // The invited person opens the link; this also signs the first one out.
  await page.goto(link);
  await press(page, "Sign in with Google");
  await expect(heading(page, "Join a workspace")).toBeFocused();
  await press(page, "Accept invite");
  await expect(page.getByText("You joined the workspace.")).toBeVisible();
});
