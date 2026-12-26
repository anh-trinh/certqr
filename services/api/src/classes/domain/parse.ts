import { lengthOf, REORDERS_OR_BREAKS } from "./characters.ts";

export const MAX_ROWS = 60;
export const MAX_NAME_LENGTH = 60;

const SCRATCH_PROJECT = /^https:\/\/scratch\.mit\.edu\/projects\/(\d+)\/?$/;

export interface StudentRow {
  givenName: string;
  familyName: string;
  scratchUrl: string;
}

// An error names the line and the problem, never the text on the line, so it
// is safe to log and to show next to the row.
export interface PasteError {
  line: number;
  code:
    | "missing-name"
    | "name-too-long"
    | "bad-characters"
    | "bad-link"
    | "duplicate-project"
    | "too-many-rows";
}

export interface PasteResult {
  rows: StudentRow[];
  errors: PasteError[];
}

export type RowProblem = Exclude<PasteError["code"], "too-many-rows">;

export function projectIdOf(scratchUrl: string): string | undefined {
  return SCRATCH_PROJECT.exec(scratchUrl)?.[1];
}

function cells(line: string): string[] {
  const separator = line.includes("\t") ? "\t" : ",";
  return line.split(separator).map((cell) => cell.normalize("NFC").trim());
}

// `seen` holds the project IDs already taken, in the paste or in the class.
export function rowProblem(
  row: StudentRow,
  seen: ReadonlySet<string>,
): RowProblem | undefined {
  if (row.givenName === "") return "missing-name";
  const names = [row.givenName, row.familyName];
  if (names.some((name) => REORDERS_OR_BREAKS.test(name))) {
    return "bad-characters";
  }
  if (names.some((name) => lengthOf(name) > MAX_NAME_LENGTH)) {
    return "name-too-long";
  }
  const projectId = projectIdOf(row.scratchUrl);
  if (projectId === undefined) return "bad-link";
  if (seen.has(projectId)) return "duplicate-project";
  return undefined;
}

export function parsePaste(text: string): PasteResult {
  const lines = text
    .split(/\r?\n/)
    .map((content, index) => ({ content, line: index + 1 }))
    .filter(({ content }) => content.trim() !== "");

  const extra = lines[MAX_ROWS];
  if (extra) {
    return { rows: [], errors: [{ line: extra.line, code: "too-many-rows" }] };
  }

  const rows: StudentRow[] = [];
  const errors: PasteError[] = [];
  const seen = new Set<string>();

  for (const { content, line } of lines) {
    const [givenName = "", familyName = "", scratchUrl = ""] = cells(content);
    const row = { givenName, familyName, scratchUrl };
    const code = rowProblem(row, seen);
    if (code) {
      errors.push({ line, code });
      continue;
    }
    seen.add(projectIdOf(scratchUrl) ?? "");
    rows.push(row);
  }
  return { rows, errors };
}
