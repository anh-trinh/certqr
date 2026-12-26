import { expect, test } from "vitest";
import { parseAccounts } from "./accounts.ts";

const account = (name: string) => ({
  email: `${name}@example.test`,
  password: "fake-password",
});
const NAMES = ["owner-a", "issuer-b", "other-c", "unverified-d"];
const all = Object.fromEntries(NAMES.map((name) => [name, account(name)]));

test("reads the four accounts", () => {
  expect(parseAccounts(JSON.stringify(all))["owner-a"].email).toBe(
    "owner-a@example.test",
  );
});

test.each([
  ["no value", undefined],
  ["broken JSON", '{"owner-a": fake-password'],
  ["a list", "[]"],
  ["a missing account", JSON.stringify({ ...all, "other-c": undefined })],
  ["an empty password", JSON.stringify({ ...all, "owner-a": { email: "x" } })],
])("refuses %s without repeating the value", (_case, value) => {
  expect(() => parseAccounts(value)).toThrow(/^The synthetic users/);
  expect(() => parseAccounts(value)).not.toThrow(/fake-password/);
});
