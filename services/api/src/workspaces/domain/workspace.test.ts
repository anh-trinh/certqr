import { describe, expect, test } from "vitest";
import { parseNewWorkspace } from "./workspace.ts";

describe("new workspace input", () => {
  test.each([["Robot Club"], ["a".repeat(100)], ["🤖".repeat(100)]])(
    "accepts the name %s",
    (name) => {
      expect(parseNewWorkspace({ name })).toEqual({ name });
    },
  );

  test.each<[string, unknown]>([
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
