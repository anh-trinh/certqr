import { expect, test } from "./fixtures.ts";
import { expectRefused } from "./workspace.ts";

const card = { tag: "@M1.3" };

test("refuses a request without a token", card, async ({ anonymous }) => {
  expectRefused(await anonymous("GET", "/me"), 401);
});

test("answers who is signed in", card, async ({ accounts, as }) => {
  const me = await (
    await as("owner-a")
  )<{ email: string; emailVerified: boolean }>("GET", "/me");
  expect(me.status).toBe(200);
  // A boolean, so a failure cannot print the reply.
  expect(me.body.email === accounts["owner-a"].email).toBe(true);
  expect(me.body.emailVerified).toBe(true);
});

// The web app's own fallback page must not take the place of an API 404.
test("keeps an API 404 a 404", card, async ({ as }) => {
  const answer = await (await as("owner-a"))("GET", "/no-such-route");
  expectRefused(answer, 404);
  expect(answer.body).toBeDefined();
});
