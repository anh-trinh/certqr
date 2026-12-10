import { DomainError } from "../../shared/domain/errors.ts";

export const ROLES = ["owner", "editor", "issuer", "viewer"] as const;

// Estimates from the API draft that bound abuse, not measurements.
export const MAX_OWNED_WORKSPACES = 5;
const MAX_NAME_LENGTH = 100;
// The name is shown publicly as the issuer, so it must not break the line or
// reorder the text around it. Joiners stay: emoji and some scripts need them.
const REORDERS_OR_BREAKS = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;
const INVISIBLE = /[\s\p{Default_Ignorable_Code_Point}]/gu;

export type Role = (typeof ROLES)[number];

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
}

export interface Membership {
  workspaceId: string;
  sub: string;
  email: string;
  role: Role;
}

export function parseNewWorkspace(input: unknown): Pick<Workspace, "name"> {
  if (typeof input !== "object" || input === null) {
    throw new DomainError("invalid");
  }
  const { name, ...extra } = input as Record<string, unknown>;
  if (typeof name !== "string" || Object.keys(extra).length > 0) {
    throw new DomainError("invalid");
  }
  // Counted in characters, as the API draft does, not in UTF-16 units.
  if (
    [...name].length > MAX_NAME_LENGTH ||
    REORDERS_OR_BREAKS.test(name) ||
    name.replace(INVISIBLE, "") === ""
  ) {
    throw new DomainError("invalid");
  }
  return { name: name.trim() };
}
