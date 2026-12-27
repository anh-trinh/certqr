import { describe, expect, test } from "vitest";
import { canIssue, unconfirmed } from "./issue.ts";

const linked = { scratchUrl: "https://scratch.mit.edu/projects/1" };
const confirmed = {
  ...linked,
  confirmation: { by: "sub-kim", at: "2026-01-02T03:04:05.000Z" },
};

describe("canIssue", () => {
  test("is false while a row with a link is unconfirmed, and names it", () => {
    expect(canIssue([confirmed, linked])).toBe(false);
    expect(unconfirmed([confirmed, linked])).toEqual([linked]);
  });

  test("is true when every linked row is confirmed", () => {
    expect(canIssue([confirmed])).toBe(true);
  });

  test("lets a row without a link through", () => {
    expect(canIssue([{ scratchUrl: "" }, confirmed])).toBe(true);
  });
});
