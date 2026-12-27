import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// ADR 0021: the Scratch Terms of Service forbid automated access, so nothing
// here asks Scratch for anything. A player frame that a person opens is the one
// exception.
const ROOT = join(import.meta.dirname, "..");
const SKIPPED = /(^|[\\/])(node_modules|dist|cdk\.out|coverage)([\\/]|$)/;
const SOURCE = /\.(?:[cm]?[jt]sx?|json|html)$/;

// shortcut: reads the text, so an address built from parts is not seen; the
// app's CSP still blocks it in a browser. Parse the code if that stops being
// enough.
const FORBIDDEN = [
  /api\.scratch\.mit\.edu/i,
  /\b(?:fetch|request|get|post|goto|axios)\s*(?:<[^>]*>)?\(\s*(?:new URL\(\s*)?["'`][^"'`]*scratch\.mit\.edu/i,
];
const requestsScratch = (text) =>
  FORBIDDEN.some((pattern) => pattern.test(text));

function sources(folder) {
  return readdirSync(join(ROOT, folder), { recursive: true })
    .filter((path) => SOURCE.test(path) && !SKIPPED.test(path))
    .map((path) => join(folder, path));
}

describe("no automated access to Scratch", () => {
  it.each([
    'await fetch("https://scratch.mit.edu/projects/1")',
    "fetch(`https://scratch.mit.edu/users/${name}`)",
    'https.get(new URL("https://scratch.mit.edu/projects/1"))',
    'const host = "api.scratch.mit.edu";',
  ])("catches %s", (code) => {
    expect(requestsScratch(code)).toBe(true);
  });

  it("lets a player frame and a typed link through", () => {
    expect(
      requestsScratch(
        "<iframe src={`https://scratch.mit.edu/projects/${id}/embed`} />",
      ),
    ).toBe(false);
  });

  it("finds no request for Scratch under services, apps or tools", () => {
    const files = ["services", "apps", "tools"]
      .flatMap(sources)
      .filter((path) => !path.endsWith("no-scratch-requests.test.mjs"));

    expect(files.length).toBeGreaterThan(50);
    expect(
      files.filter((path) =>
        requestsScratch(readFileSync(join(ROOT, path), "utf8")),
      ),
    ).toEqual([]);
  });
});
