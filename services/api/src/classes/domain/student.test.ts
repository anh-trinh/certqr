import { describe, expect, test } from "vitest";
import { MAX_ROWS } from "./parse.ts";
import { parseNewStudents, parseStudentEdit } from "./student.ts";

const row = (n: number) => ({
  givenName: "Mai",
  familyName: "Tran",
  scratchUrl: `https://scratch.mit.edu/projects/${String(n)}/`,
  projectTitle: "Cat Game",
});
const invalid = expect.objectContaining({ kind: "invalid" });

describe("parseNewStudents", () => {
  test("keeps the four fields, trimmed and in NFC", () => {
    const [kept] = parseNewStudents(
      {
        rows: [
          {
            givenName: " Thắng ".normalize("NFD"),
            familyName: "Nguyễn Đức",
            scratchUrl: row(1).scratchUrl,
            projectTitle: " Mèo ".normalize("NFD"),
          },
        ],
      },
      [],
    );
    expect(kept).toEqual({
      givenName: "Thắng".normalize("NFC"),
      familyName: "Nguyễn Đức",
      scratchUrl: row(1).scratchUrl,
      projectTitle: "Mèo".normalize("NFC"),
    });
  });

  test.each([
    ["no rows key", {}],
    ["empty rows", { rows: [] }],
    ["an extra top-level field", { rows: [row(1)], note: "x" }],
    ["an extra column", { rows: [{ ...row(1), dateOfBirth: "2015-01-01" }] }],
    ["a bad link", { rows: [{ ...row(1), scratchUrl: "nope" }] }],
    ["a missing name", { rows: [{ ...row(1), givenName: " " }] }],
    ["a missing title", { rows: [{ ...row(1), projectTitle: "" }] }],
    ["a repeat inside the request", { rows: [row(1), row(1)] }],
    ["a cell that is not text", { rows: [{ ...row(1), givenName: 5 }] }],
  ])("refuses %s", (_label, input) => {
    expect(() => parseNewStudents(input, [])).toThrowError(invalid);
  });

  test("refuses a project the class already has", () => {
    expect(() => parseNewStudents({ rows: [row(1)] }, [row(1)])).toThrowError(
      invalid,
    );
  });

  test("allows up to the cap counting the students already saved", () => {
    const saved = Array.from({ length: MAX_ROWS - 1 }, (_, i) => row(i + 100));
    expect(parseNewStudents({ rows: [row(1)] }, saved)).toHaveLength(1);
    expect(() =>
      parseNewStudents({ rows: [row(1), row(2)] }, saved),
    ).toThrowError(invalid);
  });
});

describe("parseStudentEdit", () => {
  test("lets a student keep their own project", () => {
    expect(parseStudentEdit(row(1), [row(2)])).toEqual(row(1));
  });

  test("refuses a project another student has", () => {
    expect(() => parseStudentEdit(row(2), [row(2)])).toThrowError(invalid);
  });
});
