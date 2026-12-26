import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures.ts";
import {
  createWorkspace,
  expectRefused,
  sharedWorkspace,
  wordsOf,
} from "./workspace.ts";

const card = { tag: "@M1.4" };

const NEW_INVITE = { email: "someone@example.test", role: "viewer" };
const TEMPLATE = { name: "Not mine", html: "<p>{{student_name}}</p>" };

// Every route below a workspace, with a body that is valid for it.
const ROUTES: [method: string, path: string, body?: unknown][] = [
  ["GET", ""],
  ["GET", "/members"],
  ["GET", "/invites"],
  ["POST", "/invites", NEW_INVITE],
  ["DELETE", `/invites/${"a".repeat(64)}`],
  ["GET", "/templates"],
  ["POST", "/templates", TEMPLATE],
  ["POST", "/templates/check", { html: TEMPLATE.html }],
  ["POST", `/templates/${randomUUID()}/versions`, TEMPLATE],
  ["GET", `/templates/${randomUUID()}/versions/1`],
  ["POST", `/templates/${randomUUID()}/versions/1/preview`, {}],
];

test(
  "M1-11 hides every route of a workspace from another user",
  card,
  async ({ as }) => {
    const [owner, issuer, other] = await Promise.all([
      as("owner-a"),
      as("issuer-b"),
      as("other-c"),
    ]);
    const id = await sharedWorkspace(owner, issuer);
    const missing = wordsOf(await other("GET", `/workspaces/${randomUUID()}`));

    for (const [method, path, body] of ROUTES) {
      await test.step(`${method} ${path || "/"}`, async () => {
        const answer = await other(method, `/workspaces/${id}${path}`, body);
        expectRefused(answer, 404);
        // The same words as for a workspace that does not exist.
        expect(wordsOf(answer)).toEqual(missing);
      });
    }
  },
);

test("M1-09 lists only a user's own workspaces", card, async ({ as }) => {
  const [owner, issuer, other] = await Promise.all([
    as("owner-a"),
    as("issuer-b"),
    as("other-c"),
  ]);
  const idsOf = async (call: typeof owner) => {
    const list = await call<{ items: { id: string }[] }>("GET", "/workspaces");
    expect(list.status).toBe(200);
    return list.body.items.map(({ id }) => id);
  };
  const shared = await sharedWorkspace(owner, issuer);
  const theirs =
    (await idsOf(other))[0] ?? (await createWorkspace(other, "Robotics club"));

  const [mine, others] = [await idsOf(owner), await idsOf(other)];
  expect(mine).toContain(shared);
  expect(mine).not.toContain(theirs);
  expect(others).toContain(theirs);
  expect(others).not.toContain(shared);
});
