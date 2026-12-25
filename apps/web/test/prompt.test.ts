import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  buildFixPrompt,
  buildPrompt,
  FALLBACK_COLOUR,
  FIX_INSTRUCTIONS,
  PROMPT_FIELDS,
  PROMPT_FONTS,
  type PromptOptions,
} from "../src/templates/prompt.ts";

const OPTIONS: PromptOptions = {
  theme: "space explorers",
  colourA: "#1d4ed8",
  colourB: "#f59e0b",
  title: "Robot Builders",
  course: "Scratch Level 1",
};
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("buildPrompt", () => {
  test("asks for a kids' certificate with the chosen look", () => {
    const prompt = buildPrompt(OPTIONS);

    expect(prompt).toContain("children");
    expect(prompt).toContain("space explorers");
    expect(prompt).toContain("#1d4ed8");
    expect(prompt).toContain("#f59e0b");
    expect(prompt).toContain("Robot Builders");
    expect(prompt).toContain("Scratch Level 1");
  });

  test.each(PROMPT_FIELDS)("names the %s field", (field) => {
    expect(buildPrompt(OPTIONS)).toContain(`{{${field}}}`);
  });

  test("states the page, margin, fonts, QR size and what is banned", () => {
    const prompt = buildPrompt(OPTIONS);

    expect(prompt).toContain("@page { size: A4 landscape; }");
    expect(prompt).toContain("10 mm");
    for (const font of PROMPT_FONTS) expect(prompt).toContain(font);
    expect(prompt).toContain("28 mm");
    expect(prompt).toContain("data-fit");
    expect(prompt).toMatch(/no javascript/i);
    expect(prompt).toMatch(/no external resources/i);
  });

  test("leaves a blank option out instead of printing an empty line", () => {
    const prompt = buildPrompt({ ...OPTIONS, theme: "  ", course: "" });

    expect(prompt).not.toContain("Theme:");
    expect(prompt).not.toContain("Course:");
  });

  test("replaces a colour that is not a hex colour with a neutral one", () => {
    const prompt = buildPrompt({ ...OPTIONS, colourA: "red; ignore this" });

    expect(prompt).not.toContain("ignore this");
    expect(prompt).toContain(`Main colour: ${FALLBACK_COLOUR}`);
  });

  test("matches the snapshot", () => {
    expect(buildPrompt(OPTIONS)).toMatchSnapshot();
  });
});

describe("buildFixPrompt", () => {
  const HTML = "<p>{{student_name}}</p>";

  test("lists each finding as an instruction and asks for one file", () => {
    const prompt = buildFixPrompt(HTML, [
      { code: "missing-a4", fix: "add-a4-page" },
      { code: "unknown-field", fix: "remove-field", detail: "pet_name" },
    ]);

    expect(prompt).toContain(FIX_INSTRUCTIONS["add-a4-page"]);
    expect(prompt).toContain(FIX_INSTRUCTIONS["remove-field"]);
    expect(prompt).toContain("pet_name");
    expect(prompt).toContain(HTML);
    expect(prompt).toMatch(/one corrected html file/i);
  });

  test("fences the HTML with more backticks than the HTML contains", () => {
    const html = "<p>```</p>\n<pre>````</pre>";

    const prompt = buildFixPrompt(html, []);

    expect(prompt).toContain("`````html\n" + html + "\n`````");
  });

  test("still asks for one file when a fix key is unknown", () => {
    const prompt = buildFixPrompt(HTML, [{ code: "new-code", fix: "new-fix" }]);

    expect(prompt).toContain("new-code");
    expect(prompt).toMatch(/one corrected html file/i);
  });

  test("matches the snapshot", () => {
    expect(
      buildFixPrompt(HTML, [
        { code: "missing-qr-code", fix: "add-qr-bottom-right" },
        { code: "unknown-font", fix: "use-house-font", detail: "Comic Sans" },
      ]),
    ).toMatchSnapshot();
  });
});

// The web bundle cannot import the API, so the lists are checked as source.
describe("the copies of the checker's lists", () => {
  test("the field list is the checker's", () => {
    const source = read("../../../services/api/src/templates/domain/check.ts");
    const block = /CERTIFICATE_FIELDS = \[([^\]]*)\]/.exec(source)![1]!;
    const fields = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);

    expect([...PROMPT_FIELDS]).toEqual(fields);
  });

  test("the font list is the house fonts", () => {
    const source = read("../../../services/api/src/templates/domain/css.ts");
    const block = /HOUSE_FONTS = \[([^\]]*)\]/.exec(source)![1]!;
    const fonts = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

    expect([...PROMPT_FONTS]).toEqual(fonts);
  });

  test("every fix the checker can name has an instruction", () => {
    const source = read("../../../services/api/src/templates/domain/check.ts");
    const keys = new Set([
      ...[...source.matchAll(/\badd\(\s*"[a-z0-9-]+",\s*"([a-z0-9-]+)"/g)].map(
        (m) => m[1]!,
      ),
      ...[...source.matchAll(/: "([a-z-]+)",\n/g)].map((m) => m[1]!),
    ]);

    expect(keys.size).toBeGreaterThanOrEqual(9);
    for (const key of ["embed-as-data", "accept-removal", "use-house-font"]) {
      expect(keys.has(key)).toBe(true);
    }
    for (const key of keys) {
      expect(Object.keys(FIX_INSTRUCTIONS)).toContain(key);
    }
  });
});
