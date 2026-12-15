import { DomainError } from "../../shared/domain/errors.ts";

// A copy of the API's field pattern: the render bundle holds no API source, and
// fill.test.ts fails if the two differ.
export const FIELD = /\{\{\s*([a-z_]+)\s*\}\}/g;

// These two fill an img src, so only an embedded picture may go there.
const IMAGE_FIELDS = new Set(["org_logo", "qr_code"]);
const IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function valueOf(field: string, values: Record<string, string>): string {
  const value = Object.hasOwn(values, field) ? values[field]! : "";
  if (value !== "" && IMAGE_FIELDS.has(field) && !IMAGE.test(value)) {
    throw new DomainError("invalid");
  }
  return value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);
}

// One pass over the template, so a value is never read as a field.
export function fill(html: string, values: Record<string, string>): string {
  return html.replace(FIELD, (_, field: string) => valueOf(field, values));
}
