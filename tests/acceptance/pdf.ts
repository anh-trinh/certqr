// Just enough PDF reading for our own class PDF, which pdf-lib saves with
// plain objects: the page count, and the letters its fonts map to.
import { Buffer } from "node:buffer";
import { inflateSync } from "node:zlib";

export function pageCount(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0;
}

function streams(pdf: Buffer): string[] {
  const text = pdf.toString("latin1");
  return [...text.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap(
    ([, body]) => {
      try {
        return [inflateSync(Buffer.from(body!, "latin1")).toString("latin1")];
      } catch {
        return [];
      }
    },
  );
}

const codes = (hex: string) =>
  (hex.match(/.{4}/g) ?? []).map((unit) => parseInt(unit, 16));

// Every character the ToUnicode maps can give back.
export function mappedCharacters(pdf: Buffer): Set<string> {
  const found = new Set<string>();
  const add = (...units: number[]) => found.add(String.fromCharCode(...units));
  for (const map of streams(pdf).filter((s) => s.includes("begincmap"))) {
    for (const [, block] of map.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, , to] of block!.matchAll(/<(\w+)>\s*<(\w+)>/g)) {
        add(...codes(to!));
      }
    }
    for (const [, block] of map.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      const ranges = block!.matchAll(/<(\w+)>\s*<(\w+)>\s*<(\w+)>/g);
      for (const [, first, last, to] of ranges) {
        const count = parseInt(last!, 16) - parseInt(first!, 16);
        for (let step = 0; step <= count; step += 1) {
          add(parseInt(to!, 16) + step);
        }
      }
    }
  }
  return found;
}
