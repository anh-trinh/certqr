// A copy of the renderer's field pattern and escaping, which the web bundle
// cannot import. template-fill.test.ts fails if the pattern differs from the
// API's or the renderer's. The renderer also checks that an image field holds a
// picture; the quick preview has none, so it does not need that.
export const FIELD = /\{\{\s*([a-z_]+)\s*\}\}/g;
const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

// One pass, so a value is never read as a field, and every value is text.
export function fill(html: string, values: Record<string, string>): string {
  return html.replace(FIELD, (_, field: string) =>
    (Object.hasOwn(values, field) ? values[field]! : "").replace(
      /[&<>"']/g,
      (char) => ENTITIES[char]!,
    ),
  );
}
