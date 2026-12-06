import { expect, test } from "vitest";
import { decideStop } from "./stop-check.mjs";

test("lets Claude stop when the check passes", () => {
  expect(decideStop({ stop_hook_active: false }, 0)).toBe(0);
});

test("keeps Claude working when the check fails", () => {
  expect(decideStop({ stop_hook_active: false }, 1)).toBe(2);
});

test("lets Claude stop when a stop hook already continued the session", () => {
  expect(decideStop({ stop_hook_active: true }, 1)).toBe(0);
});
