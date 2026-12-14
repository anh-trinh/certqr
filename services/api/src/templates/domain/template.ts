import { createHash } from "node:crypto";
import { DomainError } from "../../shared/domain/errors.ts";

// The limit of T14 in docs/threat-model.md.
export const MAX_HTML_BYTES = 300 * 1024;
const MAX_NAME_LENGTH = 100;
const FIELD = /\{\{\s*([a-z_]+)\s*\}\}/g;

export interface TemplateVersion {
  workspaceId: string;
  templateId: string;
  version: number;
  name: string;
  hash: string;
  createdAt: string;
}

export interface NewTemplate {
  name: string;
  html: string;
}

export function parseNewTemplate(input: unknown): NewTemplate {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const { name, html, ...extra } = input as Record<string, unknown>;
  if (
    typeof name !== "string" ||
    typeof html !== "string" ||
    Object.keys(extra).length > 0 ||
    name.trim() === "" ||
    [...name].length > MAX_NAME_LENGTH ||
    html === ""
  ) {
    throw new DomainError("invalid");
  }
  if (Buffer.byteLength(html) > MAX_HTML_BYTES) {
    throw new DomainError("too-large");
  }
  return { name: name.trim(), html };
}

export function hashOf(html: string): string {
  return createHash("sha256").update(html, "utf8").digest("hex");
}

export function fieldsOf(html: string): string[] {
  return [...new Set([...html.matchAll(FIELD)].map((match) => match[1]!))];
}

// A certificate must never render from HTML other than what was saved.
export function verified(html: string, hash: string): string {
  if (hashOf(html) !== hash) {
    throw new Error("template does not match its hash");
  }
  return html;
}
