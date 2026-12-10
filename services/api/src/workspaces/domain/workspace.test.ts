import { describe, expect, test } from "vitest";
import { parseNewWorkspace } from "./workspace.ts";

describe("new workspace input", () => {
  test.each([["Robot Club"], ["a".repeat(100)], ["🤖".repeat(100)]])(
    "accepts the name %s",
    (name) => {
      expect(parseNewWorkspace({ name })).toEqual({ name });
    },
  );

  test("stores the name without surrounding spaces", () => {
    expect(parseNewWorkspace({ name: "  Robot Club  " })).toEqual({
      name: "Robot Club",
    });
  });

  test.each<[string, unknown]>([
    ["a newline in the name", { name: "Robot\nClub" }],
    ["a line separator in the name", { name: "Robot\u2028Club" }],
    ["a right-to-left override", { name: "Robot \u202EbulC" }],
    ["only zero-width characters", { name: "\u200B\u200D" }],
    ["only a blank filler letter", { name: "\u3164" }],
    ["no body", null],
    ["text", "Robot Club"],
    ["a list", ["Robot Club"]],
    ["no name", {}],
    ["a number as name", { name: 7 }],
    ["an empty name", { name: "" }],
    ["a blank name", { name: "   " }],
    ["101 characters", { name: "a".repeat(101) }],
    ["another property", { name: "Robot Club", owner: "sub-other" }],
  ])("refuses %s", (_label, input) => {
    expect(() => parseNewWorkspace(input)).toThrow(
      expect.objectContaining({ kind: "invalid" }) as Error,
    );
  });
});
