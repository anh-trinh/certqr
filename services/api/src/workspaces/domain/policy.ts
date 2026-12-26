import { ROLES, type Role } from "./workspace.ts";

// The only place that says which role may do what (T03).
const OWNER: readonly Role[] = ["owner"];
const TEMPLATE_AUTHORS: readonly Role[] = ["owner", "editor"];
// Also the only roles that may see children's names.
const ISSUERS: readonly Role[] = ["owner", "issuer"];

const RULES = {
  "workspace:read": ROLES,
  "members:list": ROLES,
  "invites:list": OWNER,
  "invites:create": OWNER,
  "invites:revoke": OWNER,
  "templates:list": ROLES,
  "templates:create": TEMPLATE_AUTHORS,
  "classes:list": ROLES,
  "classes:create": ISSUERS,
  "classes:delete": OWNER,
  "students:list": ISSUERS,
  "students:edit": ISSUERS,
  "rows:check": ISSUERS,
  "certificates:issue": ISSUERS,
  "certificates:list": ISSUERS,
  "certificates:revoke": ISSUERS,
  "jobs:read": ISSUERS,
} satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof RULES;

export function can(role: Role, action: Action): boolean {
  return RULES[action].includes(role);
}
