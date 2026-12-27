import { randomBytes } from "node:crypto";
import { expect, test } from "./fixtures.ts";
import {
  createWorkspace,
  expectRefused,
  invite,
  wordsOf,
} from "./workspace.ts";

const card = { tag: "@M1.5" };

test(
  "accepts an invite once, and only from the invited user",
  card,
  async ({ accounts, as }, { project }) => {
    const [owner, issuer, other, unverified] = await Promise.all([
      as("owner-a"),
      as("issuer-b"),
      as("other-c"),
      as("unverified-d"),
    ]);
    const id = await createWorkspace(owner, `Invites in ${project.name}`);
    const forIssuer = await invite(owner, id, accounts["issuer-b"].email);
    const forUnverified = await invite(
      owner,
      id,
      accounts["unverified-d"].email,
    );
    const accept = (call: typeof owner, token: string) =>
      call("POST", "/invites/accept", { token });

    const refused = [
      await accept(other, forIssuer.token),
      // The right email, but Google never verified it.
      await accept(unverified, forUnverified.token),
      await accept(issuer, randomBytes(32).toString("base64url")),
    ];
    expect((await accept(issuer, forIssuer.token)).status).toBe(204);
    refused.push(await accept(issuer, forIssuer.token));

    for (const answer of refused) {
      expectRefused(answer, 404);
      expect(wordsOf(answer)).toEqual(wordsOf(refused[0]!));
    }
    const members = await owner<{ items: { role: string }[] }>(
      "GET",
      `/workspaces/${id}/members`,
    );
    expect(members.body.items.map(({ role }) => role).sort()).toEqual([
      "issuer",
      "owner",
    ]);
  },
);
