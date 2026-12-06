import path from "node:path";
import { expect, test } from "vitest";
import { shouldFormat } from "./format-edited-file.mjs";

const projectDir = path.resolve("fake-project");
const inProject = (...parts) => path.join(projectDir, ...parts);

test("formats a supported file inside the project", () => {
  expect(shouldFormat(inProject("services", "a.ts"), projectDir)).toBe(true);
});

test("skips a file with an unsupported extension", () => {
  expect(shouldFormat(inProject("logo.png"), projectDir)).toBe(false);
});

test("skips every file under .handbook", () => {
  expect(shouldFormat(inProject(".handbook", "a.md"), projectDir)).toBe(false);
  expect(shouldFormat(inProject(".Handbook", "a.md"), projectDir)).toBe(false);
});

test("skips a file outside the project", () => {
  const sibling = path.resolve(projectDir, "..", "other", "a.ts");

  expect(shouldFormat(sibling, projectDir)).toBe(false);
});

test.runIf(process.platform === "win32")("skips another drive", () => {
  expect(shouldFormat("Q:\\other\\a.ts", "C:\\fake-project")).toBe(false);
});

test("skips a missing file path", () => {
  expect(shouldFormat(undefined, projectDir)).toBe(false);
});
