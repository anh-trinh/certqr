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
