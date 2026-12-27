import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";

const PHONE = { width: 375, height: 812 };
const MAX_TABS = 40;

export const heading = (page: Page, name: string): Locator =>
  page.getByRole("heading", { name, exact: true });

// Moves inside the app: a typed address reloads the page, and a reload signs
// the user out.
export async function openInApp(page: Page, path: string): Promise<void> {
  // Text, not functions: this project's types have no DOM, as the API's code
  // must not use it.
  await page.evaluate(
    `history.pushState({}, "", ${JSON.stringify(path)});
     dispatchEvent(new PopStateEvent("popstate"));`,
  );
}

// Reaches a control the way a keyboard user does, and sees the focus on it.
export async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < MAX_TABS; presses += 1) {
    await page.keyboard.press("Tab");
    if ((await target.and(page.locator(":focus")).count()) > 0) break;
  }
  await expect(target).toBeFocused();
  await expect(target).not.toHaveCSS("outline-style", "none");
}

export async function press(page: Page, name: string): Promise<void> {
  await tabTo(page, page.getByRole("button", { name }));
  await page.keyboard.press("Enter");
}

export async function expectFitsPhone(page: Page): Promise<void> {
  await page.setViewportSize(PHONE);
  await expect
    .poll(() => page.evaluate("document.documentElement.scrollWidth"))
    .toBeLessThanOrEqual(PHONE.width);
}

// Chromium asks before a page may use the clipboard. WebKit has no such
// permission: the key press is enough.
export async function allowCopying(page: Page): Promise<void> {
  const context = page.context();
  if (context.browser()?.browserType().name() !== "chromium") return;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
}
