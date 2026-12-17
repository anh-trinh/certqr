import { hasStrings, listOf, type Loaded } from "../api.ts";

export interface Saved {
  id: string;
  name: string;
  version: number;
}

// The latest version of each saved template is the one to show.
export function readSaved(data: unknown): Saved[] | null {
  const items = (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  const saved: Saved[] = [];
  for (const item of items as unknown[]) {
    const versions = (item as { versions?: unknown } | null)?.versions;
    if (!hasStrings(item, "id", "name") || !Array.isArray(versions)) {
      return null;
    }
    const numbers = (versions as { version?: unknown }[]).map(
      (entry) => entry.version,
    );
    if (numbers.length === 0 || !numbers.every((n) => typeof n === "number")) {
      return null;
    }
    saved.push({
      id: item.id,
      name: item.name,
      version: Math.max(...(numbers as number[])),
    });
  }
  return saved;
}

export interface Checked {
  html: string;
  findings: { code: string; fix: string; detail?: string }[];
}

// The check route's reply: the cleaned HTML and what is still wrong with it.
export function readChecked(data: unknown): Checked | null {
  const findings = (data as { findings?: unknown } | null)?.findings;
  if (!hasStrings(data, "html") || !Array.isArray(findings)) return null;
  const read: Checked["findings"] = [];
  for (const found of findings as unknown[]) {
    if (!hasStrings(found, "code", "fix")) return null;
    const detail = (found as { detail?: unknown }).detail;
    read.push({
      code: found.code,
      fix: found.fix,
      ...(typeof detail === "string" ? { detail } : {}),
    });
  }
  return { html: data.html, findings: read };
}

export const readWorkspace = (data: unknown) =>
  hasStrings(data, "name", "role") ? data : null;
export const readLibrary = (data: unknown) => listOf(data, "id", "name");
export const readTemplate = (data: unknown) =>
  hasStrings(data, "name", "html") ? data : null;

// What the picker holds: "library:<id>" or "saved:<id>:<version>".
export function parseChoice(choice: string) {
  const [kind, id = "", version = ""] = choice.split(":");
  return kind === "library"
    ? ({ kind, id } as const)
    : ({ kind: "saved", id, version } as const);
}

// Everything the page needs, or nothing while any part is still to come.
export function allReady<A, B, C>(
  a: Loaded<A>,
  b: Loaded<B>,
  c: Loaded<C>,
): { a: A; b: B; c: C } | null {
  if (a.state !== "ready" || b.state !== "ready" || c.state !== "ready") {
    return null;
  }
  return { a: a.data, b: b.data, c: c.data };
}
