import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const card = { tag: "@M1.2" };

const signInButton = (page: Page) =>
  page.getByRole("button", { name: "Sign in with Google" });
const workspaces = (page: Page) =>
  page.getByRole("heading", { name: "Your workspaces" });

test(
  "M1-01 signs in to the workspaces page",
  card,
  async ({ page, signIn }) => {
    await signIn(page, "owner-a");
    await expect(workspaces(page)).toBeVisible();
  },
);

test("signs out and stays signed out", card, async ({ page, signIn }) => {
  await signIn(page, "owner-a");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(signInButton(page)).toBeVisible();
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
  await expect(workspaces(page)).toBeHidden();
});

test(
  "asks for a new sign-in after a reload",
  card,
  async ({ page, signIn }) => {
    await signIn(page, "owner-a");
    await page.reload();
    await expect(signInButton(page)).toBeVisible();
    await signIn(page, "owner-a");
    await expect(workspaces(page)).toBeVisible();
  },
);

test("S-02 keeps no token in Web Storage", card, async ({ page, signIn }) => {
  const answered = page.waitForResponse((response) =>
    response.url().endsWith("/oauth2/token"),
  );
  await signIn(page, "owner-a");
  const body = (await (await answered).json()) as Record<string, unknown>;
  const tokens = ["access_token", "id_token", "refresh_token"]
    .map((name) => body[name])
    .filter((token) => typeof token === "string");
  expect(tokens.length).toBeGreaterThanOrEqual(2);

  // Only key names leave the page, so a failure cannot print a token.
  const keys = await page.evaluate(
    (secrets) =>
      [localStorage, sessionStorage].flatMap((storage) =>
        Object.entries(storage)
          .filter(([, value]) =>
            secrets.some((secret) => String(value).includes(secret)),
          )
          .map(([key]) => key),
      ),
    tokens,
  );
  expect(keys).toEqual([]);
});
