import { expect, test } from "vitest";
import { lineFor } from "./reporter.ts";

const CASE = {
  title: "signs in",
  expectedStatus: "passed" as const,
  location: { file: "a.e2e.ts", line: 7, column: 1 },
};

test("prints a pass with its time", () => {
  const result = { status: "passed" as const, duration: 1240 };
  expect(lineFor(CASE, result, "webkit")).toBe(
    "PASS [webkit] signs in (1.2 s)",
  );
});

test("prints a failure without the call log, which repeats typed text", () => {
  const message = '\u001b[31mTimed out\u001b[39m\n  - fill("fake-password")';
  const result = {
    status: "failed" as const,
    duration: 1,
    error: { message },
  };
  expect(lineFor(CASE, result, "chromium")).toBe(
    "FAIL [chromium] signs in (line 7): Timed out",
  );
});

test("does not call a skipped test a pass", () => {
  const result = { status: "skipped" as const, duration: 0 };
  expect(lineFor(CASE, result, "chromium")).toBe("SKIP [chromium] signs in");
});
