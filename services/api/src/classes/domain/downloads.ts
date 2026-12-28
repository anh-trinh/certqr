// Download links and the file names a teacher gets (US-06).
import {
  publicDisplayName,
  type PersonName,
} from "../../certificates/domain/display-name.ts";

export const DOWNLOAD_LINK_SECONDS = 300;

export type DownloadLink = (
  fileKey: string,
  fileName: string,
) => Promise<string>;

// Vietnamese sorts and addresses people by given name.
export function inNameOrder<Person extends PersonName>(
  people: readonly Person[],
): Person[] {
  const { compare } = new Intl.Collator("vi");
  return [...people].sort(
    (a, b) =>
      compare(a.givenName, b.givenName) || compare(a.familyName, b.familyName),
  );
}

// ASCII only. Đ has no decomposition, so it is replaced by hand.
function folded(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// One PNG name per person, in the order given; equal names are numbered.
export function downloadNames(people: readonly PersonName[]): string[] {
  const taken = new Set<string>();
  return people.map((person) => {
    const base = folded(publicDisplayName(person)) || "certificate";
    let name = base;
    for (let next = 2; taken.has(name); next += 1) name = `${base}-${next}`;
    taken.add(name);
    return `${name}.png`;
  });
}
