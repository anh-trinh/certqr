import { expect, test, type Call } from "./fixtures.ts";
import { openInApp } from "./pages.ts";
import {
  confirmedClass,
  createWorkspace,
  expectRefused,
  invite,
  sharedWorkspace,
} from "./workspace.ts";

// No synthetic user is a viewer of the shared workspace, and a role cannot be
// changed, so the viewer lives in a workspace of its own.
const VIEWED = "Acceptance viewer";
const PUPILS = ["Amber", "Basil", "Coral", "Dune", "Ember"].map(
  (givenName) => ({ givenName, familyName: "Example" }),
);
const CONSENT = { consent: true, consentVersion: "2026-12-27" };
const RENDER_TIMEOUT_MS = 180_000;

async function viewedWorkspace(owner: Call, viewer: Call): Promise<string> {
  const list = await owner<{ items: { id: string; name: string }[] }>(
    "GET",
    "/workspaces",
  );
  const known = list.body.items.find(({ name }) => name === VIEWED);
  const id = known?.id ?? (await createWorkspace(owner, VIEWED));
  if ((await viewer("GET", `/workspaces/${id}`)).status === 200) return id;

  const { email } = (await viewer<{ email: string }>("GET", "/me")).body;
  const { token } = await invite(owner, id, email, "viewer");
  expect((await viewer("POST", "/invites/accept", { token })).status).toBe(204);
  return id;
}

test(
  "issues a class of five after consent",
  { tag: "@M3.3" },
  async ({ as, page, signIn }) => {
    test.setTimeout(RENDER_TIMEOUT_MS + 60_000);
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    const { id, issue } = await confirmedClass(owner, workspaceId, PUPILS);
    expectRefused(await owner("POST", issue, {}), 400);

    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${workspaceId}/classes/${id}`);
    const button = page.getByRole("button", { name: "Issue certificates" });
    await expect(button).toBeDisabled();
    await page.getByLabel(/Parents agreed/).check();
    await button.click();

    await expect(page.getByText("5 of 5 certificates ready.")).toBeVisible({
      timeout: RENDER_TIMEOUT_MS,
    });
  },
);

test(
  "refuses a viewer who tries to issue",
  { tag: "@M3.3" },
  async ({ as }) => {
    const owner = await as("owner-a");
    const viewer = await as("issuer-b");
    const workspaceId = await viewedWorkspace(owner, viewer);
    const { issue } = await confirmedClass(owner, workspaceId, PUPILS);

    expectRefused(await viewer("POST", issue, CONSENT), 403);
  },
);
