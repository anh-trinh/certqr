import { describe, expect, test } from "vitest";
import { FIELD } from "./template.ts";
import {
  DEFAULT_LONG_NAME,
  parsePreviewRequest,
  previewValues,
} from "./preview.ts";
import { LIBRARY } from "../library/library.ts";
import { readFileSync } from "node:fs";

describe("parsePreviewRequest", () => {
  test("uses a 30-character fake name when none is given", () => {
    expect(parsePreviewRequest({})).toEqual({ longName: DEFAULT_LONG_NAME });
    expect([...DEFAULT_LONG_NAME]).toHaveLength(30);
  });

  test("keeps the name it is given, trimmed", () => {
    expect(parsePreviewRequest({ longName: "  Ada Lovelace " })).toEqual({
      longName: "Ada Lovelace",
    });
  });

  test("counts characters, not UTF-16 units, against the limit of 60", () => {
    const sixty = "😀".repeat(60);

    expect(parsePreviewRequest({ longName: sixty }).longName).toBe(sixty);
    expect(() => parsePreviewRequest({ longName: `${sixty}a` })).toThrow(
      "invalid",
    );
  });

  test.each([
    ["no body object", null],
    ["a list", []],
    ["a name that is not text", { longName: 3 }],
    ["an empty name", { longName: "   " }],
    ["a control character", { longName: "Ada\u0000" }],
    ["a line break", { longName: "Ada\nLovelace" }],
    ["a bidi override", { longName: "Ada\u202Eevol" }],
    ["a zero-width space", { longName: "Ada\u200BLovelace" }],
    ["an extra property", { longName: "Ada", templateKey: "x" }],
  ])("refuses %s", (_, input) => {
    expect(() => parsePreviewRequest(input)).toThrow("invalid");
  });
});

describe("previewValues", () => {
  test("puts the long name in student_name and leaves the images empty", () => {
    const values = previewValues("Ada Lovelace");

    expect(values["student_name"]).toBe("Ada Lovelace");
    expect(values["org_logo"]).toBe("");
    expect(values["qr_code"]).toBe("");
  });

  // A field with no sample would render empty and hide a layout problem.
  test.each(LIBRARY.map(({ id }) => id))(
    "covers every field of the %s template",
    (id) => {
      const html = readFileSync(
        new URL(`../library/${id}.html`, import.meta.url),
        "utf8",
      );
      const fields = [...html.matchAll(FIELD)].map((match) => match[1]!);

      for (const field of fields) {
        expect(previewValues("x"), field).toHaveProperty(field);
      }
    },
  );
});
