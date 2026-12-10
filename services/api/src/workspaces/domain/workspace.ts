import { DomainError } from "../../shared/domain/errors.ts";

export const ROLES = ["owner", "editor", "issuer", "viewer"] as const;

// Estimates from the API draft that bound abuse, not measurements.
export const MAX_OWNED_WORKSPACES = 5;
const MAX_NAME_LENGTH = 100;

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
  if (name.trim() === "" || [...name].length > MAX_NAME_LENGTH) {
    throw new DomainError("invalid");
  }
  return { name };
}
