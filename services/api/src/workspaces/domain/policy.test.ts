import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { can, type Action } from "./policy.ts";
import { ROLES } from "./workspace.ts";

const YES = true;
const NO = false;

// Written out, not derived from the rules: owner, editor, issuer, viewer.
const EXPECTED: Record<Action, [boolean, boolean, boolean, boolean]> = {
  "workspace:read": [YES, YES, YES, YES],
  "members:list": [YES, YES, YES, YES],
  "invites:list": [YES, NO, NO, NO],
  "invites:create": [YES, NO, NO, NO],
  "invites:revoke": [YES, NO, NO, NO],
  "templates:list": [YES, YES, YES, YES],
  "templates:create": [YES, YES, NO, NO],
  "classes:list": [YES, YES, YES, YES],
  "classes:create": [YES, NO, YES, NO],
  "classes:delete": [YES, NO, NO, NO],
  "students:list": [YES, NO, YES, NO],
  "students:edit": [YES, NO, YES, NO],
  "rows:check": [YES, NO, YES, NO],
  "certificates:issue": [YES, NO, YES, NO],
  "certificates:list": [YES, NO, YES, NO],
  "certificates:revoke": [YES, NO, YES, NO],
  "jobs:read": [YES, NO, YES, NO],
};

const CASES = Object.entries(EXPECTED).flatMap(([action, allowed]) =>
  ROLES.map(
    (role, index) => [role, action as Action, allowed[index]!] as const,
  ),
);

describe("can", () => {
  test.each(CASES)("%s doing %s is %s", (role, action, allowed) => {
    expect(can(role, action)).toBe(allowed);
  });
});

const WS = "/workspaces/{workspaceId}";
const CLASS = `${WS}/classes/{classId}`;

// "caller" marks an operation that has no workspace yet and acts on the token sub.
const OPERATIONS: Record<string, Action | "caller"> = {
  "GET /me": "caller",
  "GET /workspaces": "caller",
  "POST /workspaces": "caller",
  "POST /invites/accept": "caller",
  "GET /library": "caller",
  "GET /library/{libraryId}": "caller",
  [`GET ${WS}`]: "workspace:read",
  [`GET ${WS}/members`]: "members:list",
  [`GET ${WS}/invites`]: "invites:list",
  [`POST ${WS}/invites`]: "invites:create",
  [`DELETE ${WS}/invites/{inviteId}`]: "invites:revoke",
  [`GET ${WS}/templates`]: "templates:list",
  [`POST ${WS}/templates`]: "templates:create",
  [`POST ${WS}/templates/check`]: "templates:create",
  [`POST ${WS}/templates/{templateId}/versions`]: "templates:create",
  [`GET ${WS}/templates/{templateId}/versions/{version}`]: "templates:list",
  [`POST ${WS}/templates/{templateId}/versions/{version}/preview`]:
    "templates:create",
  [`GET ${WS}/classes`]: "classes:list",
  [`POST ${WS}/classes`]: "classes:create",
  [`DELETE ${CLASS}`]: "classes:delete",
  [`GET ${CLASS}`]: "classes:list",
  [`GET ${CLASS}/students`]: "students:list",
  [`POST ${CLASS}/students`]: "students:edit",
  [`PATCH ${CLASS}/students/{studentId}`]: "students:edit",
  [`DELETE ${CLASS}/students/{studentId}`]: "students:edit",
  [`PUT ${CLASS}/students/{studentId}/confirmation`]: "rows:check",
  [`DELETE ${CLASS}/students/{studentId}/confirmation`]: "rows:check",
  [`POST ${CLASS}/issue`]: "certificates:issue",
  [`GET ${CLASS}/certificates`]: "certificates:list",
  [`POST ${WS}/certificates/{certificateId}/revoke`]: "certificates:revoke",
  [`GET ${WS}/issue-jobs/{jobId}`]: "jobs:read",
  [`GET ${WS}/issue-jobs/{jobId}/downloads`]: "certificates:list",
};

function operationsInSpec(): string[] {
  const spec = readFileSync(
    new URL("../../../../../docs/api/openapi.yaml", import.meta.url),
    "utf8",
  );
  const found: string[] = [];
  let path = "";
  for (const line of spec.split(/\r?\n/)) {
    path = /^ {2}(\/\S*):$/.exec(line)?.[1] ?? path;
    const method = /^ {4}(get|put|post|patch|delete):$/.exec(line)?.[1];
    if (method) found.push(`${method.toUpperCase()} ${path}`);
  }
  return found;
}

describe("the API draft", () => {
  test("has a rule for every operation", () => {
    expect(operationsInSpec().sort()).toEqual(Object.keys(OPERATIONS).sort());
  });

  test("uses every action in the policy table", () => {
    const used = Object.values(OPERATIONS).filter((rule) => rule !== "caller");

    // Some actions cover more than one operation.
    expect([...new Set(used)].sort()).toEqual(Object.keys(EXPECTED).sort());
  });
});
