import { createHash, randomBytes } from "node:crypto";
import { DomainError } from "../../shared/domain/errors.ts";
import type { Role } from "./workspace.ts";

export const INVITE_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
// An estimate from the API draft that bounds abuse, not a measurement.
export const MAX_PENDING_INVITES = 20;
// An invite never makes an owner.
export const INVITE_ROLES = [
  "editor",
  "issuer",
  "viewer",
] as const satisfies readonly Role[];

const TOKEN_BYTES = 32;
const MAX_TOKEN_LENGTH = 128;
const MAX_EMAIL_LENGTH = 254;
// shortcut: printable ASCII only, so internationalised addresses are refused;
// add a normalisation rule if a user needs one.
const EMAIL = /^[!-?A-~]+@[!-?A-~]+$/;

export type InviteRole = (typeof INVITE_ROLES)[number];

export interface Invite {
  // The SHA-256 hash of the token. The token itself is never stored.
  id: string;
  workspaceId: string;
  email: string;
  role: InviteRole;
  // Seconds since the epoch, which is what the table's TTL reads.
  expiresAt: number;
}

export interface StoredInvite extends Invite {
  // False once it is used or revoked.
  pending: boolean;
}

// ASCII only: toLowerCase() also folds look-alikes such as the Kelvin sign.
const lowerAscii = (text: string): string =>
  text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

function onlyFields(
  input: unknown,
  ...names: string[]
): Record<string, unknown> {
  if (
    typeof input !== "object" ||
    input === null ||
    Object.keys(input).some((key) => !names.includes(key))
  ) {
    throw new DomainError("invalid");
  }
  return input as Record<string, unknown>;
}

export function parseNewInvite(input: unknown): Pick<Invite, "email" | "role"> {
  const { email, role } = onlyFields(input, "email", "role");
  const known = INVITE_ROLES.find((allowed) => allowed === role);
  if (
    typeof email !== "string" ||
    email.length > MAX_EMAIL_LENGTH ||
    !EMAIL.test(email) ||
    !known
  ) {
    throw new DomainError("invalid");
  }
  return { email: lowerAscii(email), role: known };
}

export function parseAcceptToken(input: unknown): string {
  const { token } = onlyFields(input, "token");
  if (
    typeof token !== "string" ||
    token === "" ||
    token.length > MAX_TOKEN_LENGTH
  ) {
    throw new DomainError("invalid");
  }
  return token;
}

export function newToken(
  random: (size: number) => Buffer = randomBytes,
): string {
  return random(TOKEN_BYTES).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function canAccept(
  invite: StoredInvite,
  caller: { email: string; emailVerified: boolean },
  nowSeconds: number,
): boolean {
  return (
    invite.pending &&
    invite.expiresAt > nowSeconds &&
    caller.emailVerified &&
    lowerAscii(caller.email) === invite.email
  );
}
