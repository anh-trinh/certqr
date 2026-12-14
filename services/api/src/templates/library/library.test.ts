import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { fieldsOf, parseNewTemplate } from "../domain/template.ts";
import { LIBRARY } from "./library.ts";

const FIELDS = [
  "cert_id",
  "course_name",
  "issue_date",
  "org_logo",
  "org_name",
  "project_title",
  "qr_code",
  "skills",
  "student_name",
  "teacher_name",
];
const FONTS = ["Baloo 2", "Be Vietnam Pro", "Nunito"];

test("lists exactly the HTML files of the library", () => {
  const files = readdirSync(new URL(".", import.meta.url))
    .filter((name) => name.endsWith(".html"))
    .sort();

  expect(LIBRARY.map(({ id }) => `${id}.html`).sort()).toEqual(files);
  expect(LIBRARY.map(({ id }) => id)).toEqual(["space", "jungle", "pixel"]);
});

describe.each(LIBRARY)("the $id template", ({ id, name }) => {
  const html = readFileSync(new URL(`${id}.html`, import.meta.url), "utf8");

  test("could be saved as a workspace template", () => {
    expect(() => parseNewTemplate({ name, html })).not.toThrow();
  });

  test("has every certificate field and no other", () => {
    expect(fieldsOf(html).sort()).toEqual(FIELDS);
  });

  test("is A4 landscape with a 10 mm margin and a 28 mm QR code", () => {
    expect(html).toContain("size: A4 landscape");
    expect(html).toContain("padding: 10mm");
    expect(html).toMatch(/\.qr \{[^}]*width: 28mm;[^}]*height: 28mm;/);
  });

  test("uses the embedded fonts only", () => {
    const families = [...html.matchAll(/font(?:-family)?:([^;}]*)/g)];

    expect(families.length).toBeGreaterThan(0);
    for (const [, value] of families) {
      expect(FONTS.map((font) => `"${font}"`)).toContain(value!.trim());
    }
  });

  test("runs no script and loads nothing from outside", () => {
    expect(html).not.toMatch(
      /<script|<link|<iframe|@import|url\(|https?:|\/\/|\son[a-z]+=/i,
    );
  });
});
