import { DomainError } from "../../shared/domain/errors.ts";

// What the exact preview needs from the world. Adapters hold the AWS SDK.
export interface PreviewRenderer {
  // Renders a stored template to a PNG and returns where the file is kept.
  render(templateKey: string, values: Record<string, string>): Promise<string>;
}

export interface PreviewLinks {
  link(fileKey: string): Promise<string>;
}

// Reads a built-in template's HTML by its id from the library.
export interface LibraryReader {
  read(id: string): Promise<string>;
}

// T05: a preview link is a bearer URL, so it lives for minutes, not hours.
export const PREVIEW_LINK_SECONDS = 300;
export const MAX_LONG_NAME_LENGTH = 60;
// Thirty characters, so a layout that holds it holds most real names.
export const DEFAULT_LONG_NAME = "Alexandria Montgomery-Fitzwill";

// Control and format characters: a bidi override would turn a name around.
const HIDDEN = /[\p{Cc}\p{Cf}]/u;

export interface PreviewRequest {
  longName: string;
}

export function parsePreviewRequest(input: unknown): PreviewRequest {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new DomainError("invalid");
  }
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "longName")) throw new DomainError("invalid");
  if (body["longName"] === undefined) return { longName: DEFAULT_LONG_NAME };
  const { longName } = body;
  if (typeof longName !== "string") throw new DomainError("invalid");
  const name = longName.trim();
  if (
    name === "" ||
    [...name].length > MAX_LONG_NAME_LENGTH ||
    HIDDEN.test(name)
  ) {
    throw new DomainError("invalid");
  }
  return { longName: name };
}

// Fixed fake data, so a preview never shows a real child's name. The two image
// fields stay empty: only an embedded picture may fill them.
export function previewValues(longName: string): Record<string, string> {
  return {
    student_name: longName,
    course_name: "Creative Coding with Scratch",
    project_title: "Space Maze Adventure",
    skills: "Loops, events and variables",
    teacher_name: "Alex Rivers",
    org_name: "Sample Coding Club",
    issue_date: "16 December 2026",
    cert_id: "CQ-PREVIEW-0001",
    org_logo: "",
    qr_code: "",
  };
}
