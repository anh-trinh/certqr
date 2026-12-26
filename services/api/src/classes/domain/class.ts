import { DomainError } from "../../shared/domain/errors.ts";

const MAX_TEXT_LENGTH = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REORDERS_OR_BREAKS = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

export interface NewClass {
  name: string;
  teacherName: string;
  issueDate: string;
  templateId: string;
  templateVersion: number;
}

export interface ClassRecord extends NewClass {
  id: string;
  workspaceId: string;
  createdAt: string;
}

function label(value: unknown): string {
  if (typeof value !== "string") throw new DomainError("invalid");
  const text = value.normalize("NFC").trim();
  if (
    text === "" ||
    [...text].length > MAX_TEXT_LENGTH ||
    REORDERS_OR_BREAKS.test(text)
  ) {
    throw new DomainError("invalid");
  }
  return text;
}

function isoDate(value: unknown): string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    throw new DomainError("invalid");
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  // new Date rolls 2026-02-31 over to March, so compare it back.
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    throw new DomainError("invalid");
  }
  return value;
}

export function parseNewClass(input: unknown): NewClass {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const {
    name,
    teacherName,
    issueDate,
    templateId,
    templateVersion,
    ...extra
  } = input as Record<string, unknown>;
  if (
    Object.keys(extra).length > 0 ||
    typeof templateId !== "string" ||
    !UUID.test(templateId) ||
    typeof templateVersion !== "number" ||
    !Number.isInteger(templateVersion) ||
    templateVersion < 1
  ) {
    throw new DomainError("invalid");
  }
  return {
    name: label(name),
    teacherName: label(teacherName),
    issueDate: isoDate(issueDate),
    templateId,
    templateVersion,
  };
}
