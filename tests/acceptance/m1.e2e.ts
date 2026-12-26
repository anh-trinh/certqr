import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures.ts";
import { expectFitsPhone, heading, openInApp } from "./pages.ts";
import { expectRefused, invite, sharedWorkspace } from "./workspace.ts";

// The M1 cases that no card's own spec covers. The other IDs are in the test
// names of those specs, and docs/testing/manual has the steps of each case.
const card = { tag: "@M1" };

const REFUSED =
  "This invite cannot be accepted. Sign out and sign in with the invited email, or ask the owner for a new link.";

test("M1-02 refuses a false token", card, async ({ request }) => {
  const response = await request.get("/api/workspaces", {
    headers: { authorization: "Bearer invalid" },
  });
  const text = await response.text();
  expectRefused({ status: response.status(), text, body: undefined }, 401);
});

test(
  "M1-04 shows an invite link once",
  card,
  async ({ accounts, as, page, signIn }) => {
    const owner = await as("owner-a");
    const id = await sharedWorkspace(owner, await as("issuer-b"));
    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${id}`);
    await page.getByLabel("Email address").fill(accounts["other-c"].email);
    await page.getByLabel("Role").selectOption("issuer");
    const created = page.waitForResponse(
      (response) =>
        response.url().endsWith("/invites") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create invite link" }).click();
    const made = (await (await created).json()) as { id: string };
    try {
      await expect(page.getByLabel("Invite link")).toHaveValue(/#token=/);

      await page.reload();
      await signIn(page, "owner-a");
      await openInApp(page, `/workspaces/${id}`);
      await expect(heading(page, "Invite a person")).toBeVisible();
      await expect(page.getByLabel("Invite link")).toBeHidden();
    } finally {
      await owner("DELETE", `/workspaces/${id}/invites/${made.id}`);
    }
  },
);

test(
  "M1-05 S-01 refuses the wrong user and a false link in the same words",
  card,
  async ({ accounts, as, baseURL, newPage, signIn }) => {
    const owner = await as("owner-a");
    const id = await sharedWorkspace(owner, await as("issuer-b"));
    const made = await invite(owner, id, accounts["issuer-b"].email);
    const falseLink = `${baseURL!}/invite#token=${"a".repeat(43)}`;
    try {
      for (const link of [made.link, falseLink]) {
        const page = await newPage();
        await page.goto(link);
        await signIn(page, "other-c");
        await page.getByRole("button", { name: "Accept invite" }).click();
        await expect(page.getByRole("alert")).toHaveText(REFUSED);
      }
    } finally {
      await owner("DELETE", `/workspaces/${id}/invites/${made.id}`);
    }
  },
);

test(
  "M1-10 S-03 shows another user's workspace as not available",
  card,
  async ({ as, page, signIn }) => {
    const id = await sharedWorkspace(await as("owner-a"), await as("issuer-b"));
    const changed = id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
    const other = await as("other-c");
    await signIn(page, "other-c");
    for (const wrong of [id, changed, randomUUID(), "not-a-uuid"]) {
      await openInApp(page, `/workspaces/${wrong}`);
      await expect(page).toHaveURL(new RegExp(`/workspaces/${wrong}$`));
      await expect(page.getByRole("alert")).toHaveText(
        "This workspace is not available.",
      );
      expectRefused(await other("GET", `/workspaces/${wrong}`), 404);
      await openInApp(page, "/workspaces");
      await expect(heading(page, "Your workspaces")).toBeVisible();
    }
  },
);

test(
  "M1-W1 returns to sign-in when the session is over",
  card,
  async ({ as, page, signIn }) => {
    const id = await sharedWorkspace(await as("owner-a"), await as("issuer-b"));
    await signIn(page, "owner-a");
    // A token the API refuses, as it refuses one that is over. The app cannot
    // get a new one either.
    await page.route("**/oauth2/token", (route) => route.abort());
    await page.route("**/api/**", (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          authorization: "Bearer invalid",
        },
      }),
    );
    const refused = page.waitForResponse((response) =>
      response.url().endsWith(`/api/workspaces/${id}`),
    );
    await openInApp(page, `/workspaces/${id}`);
    expect((await refused).status()).toBe(401);
    await expect(
      page.getByRole("button", { name: "Sign in with Google" }),
    ).toBeVisible();
  },
);

test(
  "U-04 fits a phone without sideways scrolling",
  card,
  async ({ as, page, signIn }) => {
    const id = await sharedWorkspace(await as("owner-a"), await as("issuer-b"));
    await signIn(page, "owner-a");
    await expect(heading(page, "Your workspaces")).toBeVisible();
    await expectFitsPhone(page);
    await openInApp(page, `/workspaces/${id}`);
    await expect(heading(page, "Invite a person")).toBeVisible();
    await expect(page.getByRole("table", { name: "Members" })).toBeVisible();
    await expectFitsPhone(page);
  },
);
