import postcss, {
  type AtRule,
  type ChildNode,
  type Declaration,
  type Rule,
} from "postcss";
import type { Note } from "./removal.ts";

export const HOUSE_FONTS = ["Baloo 2", "Be Vietnam Pro", "Nunito"];
// A certificate needs a rule inside @media, not much more.
const MAX_DEPTH = 8;
const DEFAULT_FONT = '"Be Vietnam Pro"';
const KEYWORD_FONT =
  /^(inherit|initial|unset|revert|caption|icon|menu|status-bar)$/;

const PROPERTY_FAMILY =
  /^(background|border|margin|padding|flex|grid|font|text|outline|list-style|inset|stroke)(-[a-z]+)*$/;
const PROPERTIES = new Set(
  `-webkit-print-color-adjust align-content align-items align-self aspect-ratio
  bottom box-shadow box-sizing clear color column-gap content display fill float
  gap height justify-content justify-items justify-self left letter-spacing
  line-height max-height max-width min-height min-width object-fit
  object-position opacity order overflow overflow-wrap place-content place-items
  place-self position print-color-adjust right rotate row-gap scale size
  table-layout top transform transform-origin translate vertical-align
  white-space width word-break word-spacing z-index`.split(/\s+/),
);

// Anything else, such as image-set(), can name a URL without saying url().
const FUNCTIONS = new Set(
  `calc min max clamp var rgb rgba hsl hsla hwb lab lch oklab oklch color-mix
  linear-gradient radial-gradient conic-gradient repeating-linear-gradient
  repeating-radial-gradient repeating-conic-gradient matrix translate translatex
  translatey scale scalex scaley rotate skew skewx skewy repeat minmax
  fit-content`.split(/\s+/),
);

// One pass, left to right, so a quote inside a string cannot start a url().
// Spaces are CSS spaces. JavaScript's \s also matches NBSP, which a browser
// reads as part of the address.
const ALLOWED_TOKEN =
  /url\([\t\n\f\r ]*(?:"data:(?:image\/(?:png|jpeg|gif|webp)|font\/[a-z0-9]+)[;,][^"\\<>&\n\r\f]*"|'data:(?:image\/(?:png|jpeg|gif|webp)|font\/[a-z0-9]+)[;,][^'\\<>&\n\r\f]*'|data:(?:image\/(?:png|jpeg|gif|webp)|font\/[a-z0-9]+)[;,][^"'()\s\\<>&]*)[\t\n\f\r ]*\)|url\([\t\n\f\r ]*(?:"#[\w-]+"|'#[\w-]+'|#[\w-]+)[\t\n\f\r ]*\)|"[^"\n\r\f]*"|'[^'\n\r\f]*'/gi;
// Nothing with these is ever written, so the output reads the same to an HTML,
// SVG or CSS parser.
const UNSAFE = /[\\<&]|\{\{/;
const STRUCTURE = /["'{}@;]|\/\*/;

// An unclosed bracket swallows what is written after it, and then the output
// no longer parses.
function isBalanced(text: string): boolean {
  const open: string[] = [];
  for (const char of text) {
    if (char === "(" || char === "[") open.push(char === "(" ? ")" : "]");
    else if ((char === ")" || char === "]") && open.pop() !== char) {
      return false;
    }
  }
  return open.length === 0;
}

export function isSafeValue(value: string): boolean {
  if (UNSAFE.test(value)) return false;
  const rest = value.replace(ALLOWED_TOKEN, "");
  if (STRUCTURE.test(rest) || !isBalanced(rest)) return false;
  // Each name is read once, with or without "(", so a long value stays quick.
  return [...rest.matchAll(/([\w-]+)(\(?)/g)].every(
    ([, name, open]) => open === "" || FUNCTIONS.has(name!.toLowerCase()),
  );
}

// Quoted attribute values hold plain words. Outside them, only what a selector needs.
const PLAIN_STRING = /"[\p{L}\p{M}\p{N}_ .-]*"|'[\p{L}\p{M}\p{N}_ .-]*'/gu;
const SELECTOR = /^[\p{L}\p{M}\p{N}_ \t\n\r\f.#,>+~*:()[\]=^$|%-]*$/u;

// Selectors are copied as written. A browser reads url( as one token where
// postcss may not, and they would then disagree about where a string starts.
function isSafeSelector(selector: string): boolean {
  const rest = selector.replace(PLAIN_STRING, "");
  return SELECTOR.test(rest) && isBalanced(rest) && !/url\(/i.test(selector);
}

function houseFont(families: string, note: Note): string {
  const first = families
    .split(",")[0]!
    .trim()
    .replace(/^["']|["']$/g, "");
  const known = HOUSE_FONTS.some(
    (font) => font.toLowerCase() === first.toLowerCase(),
  );
  const variable = /^var\(/i.test(first);
  if (known || variable || KEYWORD_FONT.test(first)) return families;
  note("unknown-font", first);
  return DEFAULT_FONT;
}

// A var() that is the whole first family names one.
const FIRST_VARIABLE = /^\s*var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)\s*(?:,|$)/i;

// shortcut: a font behind two var()s, or a whole `font: var(--all)`, is not
// checked. It only changes what draws.
function familiesOf(families: string, note: Note, variables: Set<string>) {
  const name = FIRST_VARIABLE.exec(families)?.[1];
  if (name) variables.add(name);
  return houseFont(families, note);
}

// In the `font` shorthand the families follow the size and its line height.
const CALL = String.raw`(?:calc|min|max|clamp|var)\((?:[^()]|\([^()]*\))*\)`;
const LENGTH = String.raw`(?:\d*\.)?\d+(?:px|pt|pc|em|rem|ex|ch|mm|cm|q|in|%|vw|vh|vmin|vmax)`;
const SIZE = String.raw`(?:${LENGTH}|(?:xx?x?-)?(?:small|large)|medium|smaller|larger|${CALL})`;
const LINE_HEIGHT = String.raw`\s*/\s*(?:normal|[\d.]+[a-z%]*|${CALL})`;
const SHORTHAND = new RegExp(
  String.raw`^(.*?(?<!\S)${SIZE}(?:${LINE_HEIGHT})?)\s+([a-z"'].*)$`,
  "is",
);

function fontOf(
  property: string,
  value: string,
  note: Note,
  variables: Set<string>,
): string {
  if (property === "font-family" || variables.has(property)) {
    return familiesOf(value, note, variables);
  }
  if (property !== "font") return value;
  const parts = SHORTHAND.exec(value);
  if (!parts) return houseFont(value, note) === value ? value : "inherit";
  // After a var() or calc(), what follows may still be the size.
  const read = parts[1]!.endsWith(")")
    ? houseFont(parts[2]!, note)
    : familiesOf(parts[2]!, note, variables);
  return `${parts[1]!} ${read}`;
}

function declaration(
  node: Declaration,
  note: Note,
  variables: Set<string>,
): string {
  const custom = node.prop.startsWith("--");
  const property = custom ? node.prop : node.prop.toLowerCase();
  const allowed = custom
    ? /^--[\w-]+$/.test(property)
    : PROPERTIES.has(property) || PROPERTY_FAMILY.test(property);
  if (!allowed) {
    note("removed-content", property);
    return "";
  }
  // A custom property is text until var() moves it, so keep addresses out of it.
  const address = custom && node.value.includes("://");
  if (address || !isSafeValue(node.value)) {
    const external = /url\(|image-set|:\/\/|\/\//i.test(node.value);
    note(external ? "removed-external-resource" : "removed-content", property);
    return "";
  }
  const value = fontOf(property, node.value, note, variables);
  return `${property}:${value}${node.important ? "!important" : ""};`;
}

function styleRule(
  node: Rule,
  note: Note,
  variables: Set<string>,
  depth: number,
): string {
  if (!isSafeSelector(node.selector)) {
    note("removed-content", "selector");
    return "";
  }
  return `${node.selector}{${render(node.nodes, note, variables, depth + 1)}}`;
}

function atRule(
  node: AtRule,
  note: Note,
  variables: Set<string>,
  depth: number,
): string {
  const name = node.name.toLowerCase();
  const allowed = name === "page" || name === "media";
  if (allowed && isSafeSelector(node.params)) {
    const params = node.params === "" ? "" : ` ${node.params}`;
    return `@${name}${params}{${render(node.nodes ?? [], note, variables, depth + 1)}}`;
  }
  const external = name === "import";
  note(external ? "removed-external-resource" : "removed-content", `@${name}`);
  return "";
}

// Written from the parsed tree, never copied from the input.
function render(
  nodes: ChildNode[],
  note: Note,
  variables: Set<string>,
  depth: number,
): string {
  if (depth > MAX_DEPTH) {
    note("removed-content", "style");
    return "";
  }
  return nodes
    .map((node) => {
      if (node.type === "decl") return declaration(node, note, variables);
      if (node.type === "rule") return styleRule(node, note, variables, depth);
      if (node.type === "atrule") return atRule(node, note, variables, depth);
      return "";
    })
    .join("");
}

// A whole sheet or the body of a style attribute. What does not parse goes.
// `variables` collects the custom properties that hold a font family.
export function filterCss(
  css: string,
  note: Note,
  variables: Set<string>,
): string {
  try {
    // No source maps: a comment naming one would make postcss throw later.
    const { nodes } = postcss.parse(css, { map: false });
    return render(nodes, note, variables, 0);
  } catch {
    note("removed-content", "style");
    return "";
  }
}
