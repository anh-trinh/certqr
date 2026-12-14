import postcss, { type Root } from "postcss";
import type { Removal } from "./removal.ts";
import { fieldsOf } from "./template.ts";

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
const MIN_QR_MM = 20;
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
      found ||= /^a4(\s|$)/i.test(decl.value);
    });
  });
  return found;
}

function targets(selector: string, image: string): boolean {
  const last = selector
    .trim()
    .split(/[\s>+~]+/)
    .at(-1)!;
  const names = [
    ...(attribute(image, "class")?.split(/\s+/) ?? []).map((c) => `.${c}`),
    `#${attribute(image, "id") ?? ""}`,
  ].filter((name) => name.length > 1);
  return names.some((name) => last.split(/(?=[.#:[])/).includes(name));
}

// shortcut: no cascade, only rules that name the image's class or id and its
// own style. The renderer can measure the drawn size once it exists.
function isSmallQr(image: string, root: Root): boolean {
  const size = new Map<string, string>();
  for (const side of ["width", "height"]) {
    const pixels = attribute(image, side);
    if (pixels) size.set(side, `${pixels}px`);
  }
  root.walkRules((rule) => {
    if (rule.selectors.some((selector) => targets(selector, image))) {
      rule.walkDecls((decl) => void size.set(decl.prop, decl.value));
    }
  });
  postcss
    .parse(attribute(image, "style") ?? "")
    .walkDecls((decl) => void size.set(decl.prop, decl.value));

  return ["width", "height"].some((side) => {
    const length = /^([\d.]+)(mm|cm|in|pt|px)$/.exec(size.get(side) ?? "");
    if (!length) return true;
    return Number(length[1]) * MM_PER_UNIT[length[2]!]! < MIN_QR_MM;
  });
}

// The element the name sits in has to be the one that is fitted.
function hasUnfittedName(html: string): boolean {
  const parts = html.split(/(<[^>]*>)/);
  return parts.some(
    (part, index) =>
      !part.startsWith("<") &&
      /\{\{\s*student_name\s*\}\}/.test(part) &&
      !/^<(title\b|[a-z][^>]*\sdata-fit\b)/i.test(parts[index - 1] ?? ""),
  );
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
  const css = postcss.parse(styleSheet(html));
  const fields = fieldsOf(html);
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
  if (!fields.includes("student_name")) {
    add("missing-student-name", "add-student-name");
  } else if (hasUnfittedName(html)) {
    add("name-without-data-fit", "add-data-fit");
  }
  if (codes.length === 0) add("missing-qr-code", "add-qr-bottom-right");
  if (codes.some((image) => isSmallQr(image, css))) {
    add("qr-too-small", "resize-qr");
  }

  return [
    ...new Map(
      findings.map((found) => [JSON.stringify(found), found]),
    ).values(),
  ];
}
