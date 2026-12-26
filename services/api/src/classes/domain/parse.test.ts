import { describe, expect, test } from "vitest";
import {
  MAX_NAME_LENGTH,
  MAX_ROWS,
  MAX_TITLE_LENGTH,
  parsePaste,
} from "./parse.ts";

const link = (id: number | string): string =>
  `https://scratch.mit.edu/projects/${id}/`;

describe("parsePaste", () => {
  test("reads tab-separated rows pasted from a spreadsheet", () => {
    const text = `Thắng\tNguyễn Đức\t${link(1)}\tCat Game\nMai\tTran\t${link(2)}\tCat Game`;
    expect(parsePaste(text)).toEqual({
      rows: [
        {
          givenName: "Thắng",
          familyName: "Nguyễn Đức",
          scratchUrl: link(1),
          projectTitle: "Cat Game",
        },
        {
          givenName: "Mai",
          familyName: "Tran",
          scratchUrl: link(2),
          projectTitle: "Cat Game",
        },
      ],
      errors: [],
    });
  });

  test("reads comma-separated rows with Windows line endings", () => {
    const result = parsePaste(
      `Mai,Tran,${link(1)},Cat Game\r\nLinh,Le,${link(2)},Cat Game\r\n`,
    );
    expect(result.errors).toEqual([]);
    expect(result.rows.map((r) => r.givenName)).toEqual(["Mai", "Linh"]);
  });

  test("trims cells and skips blank lines without shifting line numbers", () => {
    const result = parsePaste(
      ` Mai , Tran , ${link(1)} , Cat Game \n\n\nLinh,Le,nope`,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.errors).toEqual([{ line: 4, code: "bad-link" }]);
  });

  test("normalises names to NFC", () => {
    const decomposed = "Nguyễn".normalize("NFD");
    const [row] = parsePaste(`Thắng,${decomposed},${link(1)},Cat Game`).rows;
    expect(row?.familyName).toBe("Nguyễn".normalize("NFC"));
  });

  test("allows an empty family name", () => {
    const result = parsePaste(`Mai,,${link(1)},Cat Game`);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]?.familyName).toBe("");
  });

  test("flags a missing given name", () => {
    expect(parsePaste(`,Tran,${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "missing-name" },
    ]);
  });

  test("flags a name over the limit", () => {
    const long = "a".repeat(MAX_NAME_LENGTH + 1);
    expect(parsePaste(`${long},Tran,${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "name-too-long" },
    ]);
    expect(parsePaste(`Mai,${long},${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "name-too-long" },
    ]);
  });

  test.each([
    ["a right-to-left override", "Mai\u202E"],
    ["a control character", "Mai\u0007"],
    ["a line separator", "Mai\u2028x"],
  ])("flags %s in a name", (_label, name) => {
    expect(parsePaste(`${name},Tran,${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "bad-characters" },
    ]);
    expect(parsePaste(`Mai,${name},${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "bad-characters" },
    ]);
  });

  test("counts a name in characters, so emoji are not double", () => {
    const sixty = "😀".repeat(MAX_NAME_LENGTH);
    expect(parsePaste(`${sixty},,${link(1)},Cat Game`).errors).toEqual([]);
    expect(parsePaste(`${sixty}😀,,${link(1)},Cat Game`).errors).toEqual([
      { line: 1, code: "name-too-long" },
    ]);
  });

  test("counts name length after NFC, not before", () => {
    const decomposed = "ế".repeat(MAX_NAME_LENGTH).normalize("NFD");
    expect(parsePaste(`${decomposed},,${link(1)},Cat Game`).errors).toEqual([]);
  });

  test.each([
    ["missing", "Mai,Tran"],
    ["other host", "Mai,Tran,https://example.com/projects/1/"],
    ["http", "Mai,Tran,http://scratch.mit.edu/projects/1/"],
    ["no digits", "Mai,Tran,https://scratch.mit.edu/projects/abc/"],
    ["studio", "Mai,Tran,https://scratch.mit.edu/studios/1/"],
    [
      "lookalike host",
      "Mai,Tran,https://scratch.mit.edu.evil.test/projects/1/",
    ],
  ])("flags a bad link: %s", (_label, row) => {
    expect(parsePaste(row).errors).toEqual([{ line: 1, code: "bad-link" }]);
  });

  test("accepts a link without the trailing slash", () => {
    expect(
      parsePaste("Mai,Tran,https://scratch.mit.edu/projects/7,Cat Game").errors,
    ).toEqual([]);
  });

  test("flags a missing title", () => {
    for (const row of [`Mai,Tran,${link(1)}`, `Mai\tTran\t${link(1)}\t `]) {
      expect(parsePaste(row).errors).toEqual([
        { line: 1, code: "missing-title" },
      ]);
    }
  });

  test("flags a title over the limit, counted in characters", () => {
    const longest = "😀".repeat(MAX_TITLE_LENGTH);
    expect(parsePaste(`Mai,Tran,${link(1)},${longest}`).errors).toEqual([]);
    expect(parsePaste(`Mai,Tran,${link(1)},${longest}a`).errors).toEqual([
      { line: 1, code: "title-too-long" },
    ]);
  });

  test("flags a hidden character in a title", () => {
    expect(parsePaste(`Mai,Tran,${link(1)},Cat\u202E`).errors).toEqual([
      { line: 1, code: "bad-characters" },
    ]);
  });

  test("keeps the commas of a title in a comma-separated row", () => {
    const [row] = parsePaste(`Mai,Tran,${link(1)}, Run, cat, run `).rows;
    expect(row?.projectTitle).toBe("Run, cat, run");
  });

  test("says which lines hold the errors so the rest can be saved", () => {
    const text = Array.from({ length: 8 }, (_, i) =>
      i === 4 ? "Bao,Pham,nope,Cat Game" : `Mai,Tran,${link(i + 1)},Cat Game`,
    ).join("\n");
    const result = parsePaste(text);
    expect(result.rows).toHaveLength(7);
    expect(result.errors).toEqual([{ line: 5, code: "bad-link" }]);
  });

  test("flags a repeated project on the later line only", () => {
    const result = parsePaste(
      `Mai,Tran,${link(5)},Cat Game\nLinh,Le,https://scratch.mit.edu/projects/5,Cat Game`,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.errors).toEqual([{ line: 2, code: "duplicate-project" }]);
  });

  test("accepts the maximum number of rows", () => {
    const text = Array.from(
      { length: MAX_ROWS },
      (_, i) => `Mai,Tran,${link(i + 1)},Cat Game`,
    ).join("\n");
    const result = parsePaste(text);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(MAX_ROWS);
  });

  test("rejects one row over the maximum and keeps none", () => {
    const text = Array.from(
      { length: MAX_ROWS + 1 },
      (_, i) => `Mai,Tran,${link(i + 1)},Cat Game`,
    ).join("\n");
    expect(parsePaste(text)).toEqual({
      rows: [],
      errors: [{ line: MAX_ROWS + 1, code: "too-many-rows" }],
    });
  });

  test("never puts cell text in an error", () => {
    const result = parsePaste("Nguyễn Đức Thắng,Tran,not-a-link");
    expect(JSON.stringify(result.errors)).not.toContain("Nguyễn");
    expect(JSON.stringify(result.errors)).not.toContain("not-a-link");
  });

  test("returns nothing for an empty paste", () => {
    expect(parsePaste("  \n\r\n")).toEqual({ rows: [], errors: [] });
  });
});
