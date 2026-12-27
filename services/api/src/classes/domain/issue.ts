import { DomainError } from "../../shared/domain/errors.ts";
// The rule for issuing, used by the web and by the issue endpoint.
export interface IssueRow {
  scratchUrl: string;
  confirmation?: { by: string; at: string } | undefined;
}

// A row without a link is allowed; its certificate then has no player.
export function unconfirmed<Row extends IssueRow>(rows: readonly Row[]): Row[] {
  return rows.filter((row) => row.scratchUrl !== "" && !row.confirmation);
}

export function canIssue(rows: readonly IssueRow[]): boolean {
  return unconfirmed(rows).length === 0;
}

// The text the issuer accepted: parents agreed to a public verify page with
// given name and initial. A new wording gets a new date here and in the web app.
export const CONSENT_VERSION = "2026-12-27";

export function requireConsent(body: unknown): void {
  const { consent, consentVersion } = (body ?? {}) as Record<string, unknown>;
  if (consent !== true || consentVersion !== CONSENT_VERSION) {
    throw new DomainError("invalid");
  }
}
