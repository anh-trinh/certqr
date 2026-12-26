import { expect, test } from "vitest";
import { readArgs } from "./acceptance-args.mjs";

const BASE = "https://app.example.test";

test("reads the origin and the tag", () => {
  expect(readArgs(["--base", `${BASE}/`, "--tag", "@M1.2"]).base).toBe(BASE);
});

test("matches a card tag without its longer neighbours", () => {
  const { grep } = readArgs(["--base", BASE, "--tag", "@M1.1"]);
  expect("signs in @M1.1").toMatch(new RegExp(grep));
  expect("signs in @M1.10").not.toMatch(new RegExp(grep));
  expect("signs in @M1x1").not.toMatch(new RegExp(grep));
});

test("a milestone tag also takes its cards", () => {
  const { grep } = readArgs(["--base", BASE, "--tag", "@M1"]);
  expect("signs in @M1").toMatch(new RegExp(grep));
  expect("signs in @M1.6").toMatch(new RegExp(grep));
  expect("signs in @M10.1").not.toMatch(new RegExp(grep));
});

test.each([
  [[]],
  [["--base", BASE]],
  [["--tag", "@M1"]],
  [["--base", "not a url", "--tag", "@M1"]],
  [["--base", "http://app.example.test", "--tag", "@M1"]],
  [["--base", `${BASE}/path`, "--tag", "@M1"]],
  [["--base", BASE, "--tag", "M1|.*"]],
  [["--base", BASE, "--tag", "@M1", "--other"]],
])("refuses %j with the usage line", (args) => {
  expect(() => readArgs(args)).toThrow("Usage: node tools/acceptance.mjs");
});

test("allows plain http on this computer only", () => {
  const args = ["--base", "http://localhost:4173", "--tag", "@M1"];
  expect(readArgs(args).base).toBe("http://localhost:4173");
});
