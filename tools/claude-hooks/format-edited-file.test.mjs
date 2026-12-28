import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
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

test("exits 0 and reports the cause when Prettier is not installed", () => {
  // A copy in a temporary project has no node_modules to resolve from.
  // The script sees real paths, and the macOS temporary folder is a symlink.
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "format-hook-")));
  try {
    const script = path.join(root, "tools", "claude-hooks", "hook.mjs");
    mkdirSync(path.dirname(script), { recursive: true });
    copyFileSync(
      path.join(import.meta.dirname, "format-edited-file.mjs"),
      script,
    );
    const input = { tool_input: { file_path: path.join(root, "a.ts") } };

    const run = spawnSync(process.execPath, [script], {
      input: JSON.stringify(input),
      encoding: "utf8",
    });

    expect(run.status).toBe(0);
    expect(run.stderr).toContain("prettier");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
