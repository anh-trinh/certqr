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
