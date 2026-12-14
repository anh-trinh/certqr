import sanitizeHtml from "sanitize-html";
import { DomainError } from "../../shared/domain/errors.ts";
import { filterCss, isSafeValue } from "./css.ts";
import type { Note, Removal } from "./removal.ts";
import { MAX_HTML_BYTES } from "./template.ts";

const ANY_TAG = "*";
// Declared by us, so a browser never has to guess how to decode the bytes.
const PREAMBLE = '<!doctype html>\n<meta charset="utf-8" />\n';
// A certificate nests far less, and the parser's cost grows with depth.
const MAX_DEPTH = 100;
const words = (list: string) => list.split(/\s+/);

// The parser gives these two their SVG capitals inside <svg>.
const SVG_TAGS = words(
  `svg g path circle ellipse rect line polyline polygon text tspan defs
  lineargradient radialgradient linearGradient radialGradient stop`,
);
const TAGS = new Set([
  ...SVG_TAGS,
  ...words(
    `html head body title meta style div span p h1 h2 h3 h4 h5 h6 br hr strong
    b em i u s small sup sub blockquote header footer main section article aside
    figure figcaption ul ol li table thead tbody tfoot tr td th caption colgroup
    col img`,
  ),
]);

const GLOBAL = words(
  "class id style lang title data-fit role aria-hidden aria-label",
);
const SVG_ATTRIBUTES = words(
  `viewbox preserveaspectratio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy
  dx dy d points fill stroke stroke-width stroke-linecap stroke-linejoin
  stroke-dasharray fill-opacity stroke-opacity opacity transform shape-rendering
  text-anchor dominant-baseline font-size font-weight offset stop-color
  stop-opacity gradientunits gradienttransform`,
);
const OWN_ATTRIBUTES: Record<string, string[]> = {
  ...Object.fromEntries(SVG_TAGS.map((tag) => [tag, SVG_ATTRIBUTES])),
  img: words("src alt width height"),
  meta: ["charset"],
  td: words("colspan rowspan"),
  th: words("colspan rowspan"),
  col: ["span"],
  colgroup: ["span"],
};
// SVG attributes that take CSS values, so they can carry a url().
const PAINT = new Set(["fill", "stroke", "stop-color"]);

// The two markers are filled with data URLs by the renderer.
const IMAGE_SOURCE =
  /^(data:image\/(png|jpeg|gif|webp)[;,]|\{\{\s*(org_logo|qr_code)\s*\}\}$)/i;
const EXTERNAL = /^\s*((https?|ftp|file):|\/\/)/i;

function isSafeValueOf(name: string, value: string): boolean {
  if (name === "src") return IMAGE_SOURCE.test(value);
  if (name === "charset") return /^utf-8$/i.test(value);
  return !PAINT.has(name) || isSafeValue(value);
}

function noteAttribute(tag: string, name: string, value: string, note: Note) {
  // Inline SVG needs no namespace, and pasted drawings nearly all have one.
  if (name === "xmlns") return;
  const external = EXTERNAL.test(value);
  note(
    external ? "removed-external-resource" : "removed-content",
    external || name === "src" ? tag : name,
  );
}

function attributesOf(
  tag: string,
  attributes: sanitizeHtml.Attributes,
  note: Note,
  variables: Set<string>,
): sanitizeHtml.Attributes {
  const allowed =
    tag === "style" ? [] : [...GLOBAL, ...(OWN_ATTRIBUTES[tag] ?? [])];
  const kept: sanitizeHtml.Attributes = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (!allowed.includes(name) || !isSafeValueOf(name, value)) {
      noteAttribute(tag, name, value, note);
      continue;
    }
    kept[name] = name === "style" ? filterCss(value, note, variables) : value;
  }
  return kept;
}

function options(note: Note, variables: Set<string>): sanitizeHtml.IOptions {
  let depth = 0;
  return {
    // Thrown while parsing, so a deep paste stops costing time at once.
    onOpenTag: () => {
      depth += 1;
      if (depth > MAX_DEPTH) throw new DomainError("too-large");
    },
    onCloseTag: () => {
      depth -= 1;
    },
    allowedTags: [...TAGS],
    allowedAttributes: {
      "*": [...GLOBAL, ...Object.values(OWN_ATTRIBUTES).flat()],
    },
    // The CSS in style blocks is filtered afterwards, by filterCss.
    allowVulnerableTags: true,
    parseStyleAttributes: false,
    allowedSchemes: ["data"],
    allowProtocolRelative: false,
    // Its attributes are only reported; the one meta we need is in PREAMBLE.
    exclusiveFilter: (frame) => frame.tag === "meta",
    nonTextTags: words(
      `script style textarea option xmp noscript iframe object noembed noframes
      template foreignobject foreignObject select math applet`,
    ),
    transformTags: {
      [ANY_TAG]: (tagName, attribs) => {
        if (TAGS.has(tagName)) {
          const kept = attributesOf(tagName, attribs, note, variables);
          return { tagName, attribs: kept };
        }
        const source = attribs.src ?? attribs.href ?? attribs.data ?? "";
        note(
          EXTERNAL.test(source)
            ? "removed-external-resource"
            : "removed-content",
          tagName,
        );
        return { tagName, attribs: {} };
      },
    },
  };
}

function pass(
  html: string,
  variables: Set<string>,
): { html: string; removed: Removal[] } {
  const found = new Map<string, Removal>();
  const note: Note = (code, detail) => {
    found.set(`${code} ${detail}`, { code, detail });
  };
  const body = sanitizeHtml(html, options(note, variables))
    .replace(
      /<style>([\s\S]*?)<\/style>/g,
      (_, css: string) => `<style>${filterCss(css, note, variables)}</style>`,
    )
    .trim();
  const clean = `${PREAMBLE}${body}`;
  if (Buffer.byteLength(clean) > MAX_HTML_BYTES) {
    throw new DomainError("too-large");
  }
  return { html: clean, removed: [...found.values()] };
}

export function sanitise(html: string): { html: string; removed: Removal[] } {
  // A variable can be declared before the font that names it, so a paste that
  // names one is read twice.
  const variables = new Set<string>();
  const first = pass(html, variables);
  return variables.size === 0 ? first : pass(html, variables);
}
