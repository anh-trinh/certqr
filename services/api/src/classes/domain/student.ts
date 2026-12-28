import { DomainError } from "../../shared/domain/errors.ts";
import { MAX_ROWS, projectIdOf, rowProblem, type StudentRow } from "./parse.ts";

// A student is a pending certificate until it is issued (docs/data-model.md).
export type StudentStatus = "pending" | "issued" | "revoked" | "removed";

// Who looked at the Scratch project and ticked it, by eye (ADR 0021).
export interface Confirmation {
  by: string;
  at: string;
}

export interface Student extends StudentRow {
  id: string;
  status: StudentStatus;
  confirmation?: Confirmation;
  // Set when issuing moves the student to its certificate ID.
  jobId?: string;
}

export type SeenProject = Pick<StudentRow, "scratchUrl" | "projectTitle">;

function cell(value: unknown): string {
  if (typeof value !== "string") throw new DomainError("invalid");
  return value.normalize("NFC").trim();
}

// Only these four fields are ever kept (APP 3).
function rowOf(input: unknown): StudentRow {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const { givenName, familyName, scratchUrl, projectTitle, ...extra } =
    input as Record<string, unknown>;
  if (Object.keys(extra).length > 0) throw new DomainError("invalid");
  return {
    givenName: cell(givenName),
    familyName: cell(familyName),
    scratchUrl: cell(scratchUrl),
    projectTitle: cell(projectTitle),
  };
}

// Projects already in the class, so a repeat is refused as it is in a paste.
export function takenProjects(students: readonly StudentRow[]): Set<string> {
  return new Set(
    students.flatMap(({ scratchUrl }) => projectIdOf(scratchUrl) ?? []),
  );
}

// Checks again what the browser checked, because the browser is not trusted.
export function parseNewStudents(
  input: unknown,
  existing: readonly StudentRow[],
): StudentRow[] {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const { rows, ...extra } = input as Record<string, unknown>;
  if (
    Object.keys(extra).length > 0 ||
    !Array.isArray(rows) ||
    rows.length === 0 ||
    rows.length + existing.length > MAX_ROWS
  ) {
    throw new DomainError("invalid");
  }
  const seen = takenProjects(existing);
  return rows.map((raw: unknown) => {
    const row = rowOf(raw);
    if (rowProblem(row, seen)) throw new DomainError("invalid");
    seen.add(projectIdOf(row.scratchUrl) ?? "");
    return row;
  });
}

// The link and title the teacher had on screen when they ticked.
export function parseSeenProject(input: unknown): SeenProject {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const { scratchUrl, projectTitle, ...extra } = input as Record<
    string,
    unknown
  >;
  if (Object.keys(extra).length > 0) throw new DomainError("invalid");
  const seen = {
    scratchUrl: cell(scratchUrl),
    projectTitle: cell(projectTitle),
  };
  if (!projectIdOf(seen.scratchUrl)) throw new DomainError("invalid");
  return seen;
}

// `others` is every student of the class except the one being changed.
export function parseStudentEdit(
  input: unknown,
  others: readonly StudentRow[],
): StudentRow {
  const row = rowOf(input);
  if (rowProblem(row, takenProjects(others))) throw new DomainError("invalid");
  return row;
}
