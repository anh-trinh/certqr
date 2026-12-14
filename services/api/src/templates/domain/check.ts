import postcss, { type Root } from "postcss";
import type { Removal } from "./removal.ts";

export interface Finding {
  code: string;
  fix: string;
  detail?: string;
}

const CERTIFICATE_FIELDS = [
  "cert_id",
  "course_name",
  "issue_date",
  "org_logo",
  "org_name",
  "project_title",
  "qr_code",
  "skills",
  "student_name",
  "teacher_name",
];
const REMOVAL_FIX: Record<Removal["code"], string> = {
  "removed-external-resource": "embed-as-data",
  "removed-content": "accept-removal",
  "unknown-font": "use-house-font",
};
// One paste can name thousands of fields. The first few of each say enough.
const MAX_PER_CODE = 20;
const MIN_QR_MM = 20;
const SIDES = ["width", "height"];
const MM_PER_UNIT: Record<string, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72,
  px: 25.4 / 96,
};

// Sanitised HTML escapes `<`, `>` and `"` in attributes, so these hold.
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]?.replaceAll("&quot;", '"');

const styleSheet = (html: string) =>
  [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
    .map((match) => match[1]!)
    .join("");

function hasA4(root: Root): boolean {
  let found = false;
  root.walkAtRules(/^page$/i, (page) => {
    page.walkDecls("size", (decl) => {
      found ||= /(^|\s)a4(\s|$)/i.test(decl.value);
    });
  });
  return found;
}

// The class and id names of a selector's last part, the element it styles.
function namesOf(selector: string): string[] {
  const last = selector
    .trim()
    .split(/[\s>+~]+/)
    .at(-1)!;
  // A pseudo-element draws something else.
  if (/::|:(before|after)\b/i.test(last)) return [];
  return last.split(/(?=[.#:[])/).filter((part) => /^[.#]./.test(part));
}

interface Declared {
  order: number;
  value: string;
}
type SizeRules = Map<string, Map<string, Declared>>;

// Read once, so the cost does not grow with images times rules.
function sizeRules(root: Root): SizeRules {
  const rules: SizeRules = new Map();
  let order = 0;
  root.walkRules((rule) => {
    const sides = new Map<string, Declared>();
    for (const node of rule.nodes) {
      if (node.type !== "decl" || !SIDES.includes(node.prop)) continue;
      sides.set(node.prop, { order: (order += 1), value: node.value });
    }
    if (sides.size === 0) return;
    for (const name of rule.selectors.flatMap(namesOf)) {
      rules.set(name, new Map([...(rules.get(name) ?? []), ...sides]));
    }
  });
  return rules;
}

// What the sheet's rules say about an image; the later rule wins.
function ruledSizes(image: string, rules: SizeRules): Map<string, Declared> {
  const classes = attribute(image, "class")?.split(/\s+/) ?? [];
  const names = classes.map((name) => `.${name}`);
  const won = new Map<string, Declared>();
  for (const name of [...names, `#${attribute(image, "id") ?? ""}`]) {
    for (const [side, declared] of rules.get(name) ?? []) {
      if (declared.order > (won.get(side)?.order ?? 0)) won.set(side, declared);
    }
  }
  return won;
}

// shortcut: no cascade, only rules that name the image's class or id and its
// own style. The renderer can measure the drawn size once it exists.
function sizeOf(image: string, rules: SizeRules): Map<string, string> {
  const size = new Map<string, string>();
  for (const side of SIDES) {
    const pixels = attribute(image, side);
    if (pixels) size.set(side, `${pixels}px`);
  }
  for (const [side, { value }] of ruledSizes(image, rules)) {
    size.set(side, value);
  }
  postcss
    .parse(attribute(image, "style") ?? "", { map: false })
    .walkDecls((decl) => void size.set(decl.prop, decl.value));
  return size;
}

function isShort(value: string): boolean {
  const length = /^([\d.]+)(mm|cm|in|pt|px)$/.exec(value.toLowerCase());
  if (!length) return true;
  return Number(length[1]) * MM_PER_UNIT[length[2]!]! < MIN_QR_MM;
}

// A QR code is square, so one side that is set decides both.
function isSmallQr(image: string, rules: SizeRules): boolean {
  const size = sizeOf(image, rules);
  const set = SIDES.flatMap((side) => size.get(side) ?? []).filter(
    (value) => value !== "auto",
  );
  return set.length === 0 || set.some(isShort);
}

const isFitted = (tag: string) =>
  /\sdata-fit(?=[\s/>])/.test(tag.replace(/="[^"]*"/g, ""));

// For each visible text naming the student, whether its own element is fitted.
// Sanitised HTML is well nested and escapes `<`, so tags can be read in order.
function namedElements(html: string): boolean[] {
  const open: string[] = [];
  const found: boolean[] = [];
  for (const part of html.split(/(<[^>]*>)/)) {
    if (part.startsWith("</")) open.pop();
    else if (part.startsWith("<")) {
      // The doctype and self-closed tags hold no text.
      if (!part.startsWith("<!") && !part.endsWith("/>")) open.push(part);
    } else if (/\{\{\s*student_name\s*\}\}/.test(part)) {
      const parent = open.at(-1) ?? "";
      if (!/^<(title|style)\b/.test(parent)) found.push(isFitted(parent));
    }
  }
  return found;
}

function firstOfEach(findings: Finding[]): Finding[] {
  const seen = new Map<string, number>();
  const unique = new Map(
    findings.map((found) => [JSON.stringify(found), found]),
  );
  return [...unique.values()].filter(({ code }) => {
    const count = (seen.get(code) ?? 0) + 1;
    seen.set(code, count);
    return count <= MAX_PER_CODE;
  });
}

export function check({
  html,
  removed,
}: {
  html: string;
  removed: Removal[];
}): Finding[] {
  const findings: Finding[] = removed.map(({ code, detail }) => ({
    code,
    fix: REMOVAL_FIX[code],
    detail,
  }));
  const add = (code: string, fix: string, detail?: string) => {
    findings.push(detail === undefined ? { code, fix } : { code, fix, detail });
  };
  const css = postcss.parse(styleSheet(html), { map: false });
  const names = namedElements(html);
  const images = [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]);
  const codes = images.filter((image) =>
    /\ssrc="\{\{\s*qr_code\s*\}\}"/.test(image),
  );

  if (!hasA4(css)) add("missing-a4", "add-a4-page");
  for (const [, marker] of html.matchAll(/\{\{([^{}<>]*)\}\}/g)) {
    const name = marker!.trim();
    if (!CERTIFICATE_FIELDS.includes(name)) {
      add("unknown-field", "remove-field", name);
    }
  }
  if (names.length === 0) {
    add("missing-student-name", "add-student-name");
  } else if (names.includes(false)) {
    add("name-without-data-fit", "add-data-fit");
  }
  if (codes.length === 0) add("missing-qr-code", "add-qr-bottom-right");
  const rules = sizeRules(css);
  if (codes.some((image) => isSmallQr(image, rules))) {
    add("qr-too-small", "resize-qr");
  }

  return firstOfEach(findings);
}
