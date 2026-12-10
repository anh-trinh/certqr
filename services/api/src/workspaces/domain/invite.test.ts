import { describe, expect, test } from "vitest";
import {
  canAccept,
  hashToken,
  newToken,
  parseAcceptToken,
  parseNewInvite,
  type StoredInvite,
} from "./invite.ts";

const NOW = 1_800_000_000;
const INVITE: StoredInvite = {
  id: "a".repeat(64),
  workspaceId: "w1",
  email: "kim@example.test",
  role: "issuer",
  expiresAt: NOW + 1,
  pending: true,
};
const KIM = { email: "kim@example.test", emailVerified: true };

describe("a new invite", () => {
  test.each(["editor", "issuer", "viewer"])("may give the role %s", (role) => {
    expect(parseNewInvite({ email: "kim@example.test", role })).toEqual({
      email: "kim@example.test",
      role,
    });
  });

  test("stores the email in lower case", () => {
    expect(
      parseNewInvite({ email: "Kim.Lee@Example.TEST", role: "viewer" }).email,
    ).toBe("kim.lee@example.test");
  });

  test.each([
    ["no object", "kim@example.test"],
    ["null", null],
    ["no email", { role: "viewer" }],
    ["no role", { email: "kim@example.test" }],
    ["the owner role", { email: "kim@example.test", role: "owner" }],
    ["an unknown role", { email: "kim@example.test", role: "admin" }],
    [
      "an extra field",
      { email: "kim@example.test", role: "viewer", workspaceId: "w2" },
    ],
    ["no at sign", { email: "kim.example.test", role: "viewer" }],
    ["two at signs", { email: "kim@x@example.test", role: "viewer" }],
    ["a space", { email: "kim lee@example.test", role: "viewer" }],
    ["a letter outside ASCII", { email: "Kim@example.test", role: "viewer" }],
    [
      "255 characters",
      { email: `${"k".repeat(242)}@example.test`, role: "viewer" },
    ],
  ])("is refused with %s", (_, input) => {
    expect(() => parseNewInvite(input)).toThrow("invalid");
  });

  test("allows an email of 254 characters", () => {
    const email = `${"k".repeat(241)}@example.test`;

    expect(parseNewInvite({ email, role: "viewer" }).email).toBe(email);
  });
});

describe("a token", () => {
  test("is 32 random bytes in base64url", () => {
    const sizes: number[] = [];

    const token = newToken((size) => {
      sizes.push(size);
      return Buffer.alloc(size, 0xfb);
    });

    expect(sizes).toEqual([32]);
    expect(Buffer.from(token, "base64url")).toEqual(Buffer.alloc(32, 0xfb));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test("is stored as its SHA-256 hash", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("is read from the accept body", () => {
    expect(parseAcceptToken({ token: "t" })).toBe("t");
  });

  test.each([
    ["no object", "t"],
    ["no token", {}],
    ["a number", { token: 1 }],
    ["an empty token", { token: "" }],
    ["129 characters", { token: "t".repeat(129) }],
    ["an extra field", { token: "t", role: "owner" }],
  ])("is refused with %s", (_, input) => {
    expect(() => parseAcceptToken(input)).toThrow("invalid");
  });
});

describe("accepting", () => {
  test("is allowed for the invited, verified email", () => {
    expect(canAccept(INVITE, KIM, NOW)).toBe(true);
  });

  test("ignores the case of the email", () => {
    const caller = { ...KIM, email: "KIM@Example.Test" };

    expect(canAccept(INVITE, caller, NOW)).toBe(true);
  });

  test.each([
    ["the wrong email", INVITE, { ...KIM, email: "lee@example.test" }],
    ["an unverified email", INVITE, { ...KIM, emailVerified: false }],
    // The Kelvin sign lower-cases to "k" in JavaScript.
    ["a look-alike email", INVITE, { ...KIM, email: "Kim@example.test" }],
    ["an expired invite", { ...INVITE, expiresAt: NOW }, KIM],
    ["a used or revoked invite", { ...INVITE, pending: false }, KIM],
  ])("is refused for %s", (_, invite, caller) => {
    expect(canAccept(invite, caller, NOW)).toBe(false);
  });
});
