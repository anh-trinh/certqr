import { describe, expect, test } from "vitest";
import { parseNewClass } from "./class.ts";

const TEMPLATE = "33333333-3333-4333-8333-333333333333";
const VALID = {
  name: "Scratch Basics",
  teacherName: "Ms Kim",
  issueDate: "2026-03-14",
  templateId: TEMPLATE,
  templateVersion: 2,
};

describe("parseNewClass", () => {
  test("keeps the five fields, trimmed", () => {
    expect(parseNewClass({ ...VALID, name: "  Scratch Basics " })).toEqual(
      VALID,
    );
  });

  test.each([
    ["not an object", "x"],
    ["null", null],
    ["no name", { ...VALID, name: undefined }],
    ["blank teacher", { ...VALID, teacherName: "  " }],
    ["name over 100 characters", { ...VALID, name: "a".repeat(101) }],
    ["bidi control in name", { ...VALID, name: "a\u202Eb" }],
    ["impossible date", { ...VALID, issueDate: "2026-02-31" }],
    ["date with time", { ...VALID, issueDate: "2026-03-14T00:00:00Z" }],
    ["template id not a uuid", { ...VALID, templateId: "../x" }],
    ["version zero", { ...VALID, templateVersion: 0 }],
    ["version as text", { ...VALID, templateVersion: "1" }],
    ["a student date of birth", { ...VALID, dateOfBirth: "2015-01-01" }],
  ])("refuses %s", (_label, input) => {
    expect(() => parseNewClass(input)).toThrowError(
      expect.objectContaining({ kind: "invalid" }),
    );
  });
});
