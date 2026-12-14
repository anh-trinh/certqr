import { describe, expect, test } from "vitest";
import {
  fieldsOf,
  hashOf,
  MAX_HTML_BYTES,
  parseNewTemplate,
  verified,
} from "./template.ts";

describe("parseNewTemplate", () => {
  test("keeps the HTML as sent and trims the name", () => {
    expect(parseNewTemplate({ name: " Space ", html: " <p></p>\n" })).toEqual({
      name: "Space",
      html: " <p></p>\n",
    });
  });

  test.each([
    ["not an object", "x"],
    ["null", null],
    ["no name", { html: "<p></p>" }],
    ["a blank name", { name: "  ", html: "<p></p>" }],
    ["a long name", { name: "a".repeat(101), html: "<p></p>" }],
    ["no HTML", { name: "Space" }],
    ["empty HTML", { name: "Space", html: "" }],
    ["an extra property", { name: "Space", html: "<p></p>", version: 1 }],
  ])("refuses %s", (_, input) => {
    expect(() => parseNewTemplate(input)).toThrow(
      expect.objectContaining({ kind: "invalid" }),
    );
  });

  test("measures the size limit in UTF-8 bytes", () => {
    const fits = "a".repeat(MAX_HTML_BYTES);
    const over = "ễ".repeat(MAX_HTML_BYTES / 2);

    expect(parseNewTemplate({ name: "n", html: fits }).html).toBe(fits);
    expect(() => parseNewTemplate({ name: "n", html: over })).toThrow(
      expect.objectContaining({ kind: "too-large" }),
    );
  });
});

test("fieldsOf lists each {{field}} marker once", () => {
  const html =
    "{{student_name}} {{ course_name }} {{student_name}} { x } {{Bad}}";

  expect(fieldsOf(html)).toEqual(["student_name", "course_name"]);
});

test("verified returns the HTML only while it matches its hash", () => {
  const hash = hashOf("<p>one</p>");

  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(verified("<p>one</p>", hash)).toBe("<p>one</p>");
  expect(() => verified("<p>two</p>", hash)).toThrow("hash");
});
