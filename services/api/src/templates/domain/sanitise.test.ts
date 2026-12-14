import { describe, expect, test } from "vitest";
import { sanitise } from "./sanitise.ts";
import { MAX_HTML_BYTES } from "./template.ts";

const clean = (html: string) =>
  sanitise(html).html.replace("<!doctype html>\n", "");

test("starts with the doctype, so the renderer stays out of quirks mode", () => {
  expect(sanitise("<!DOCTYPE html>\n<p>Hi</p>").html).toBe(
    "<!doctype html>\n<p>Hi</p>",
  );
});

test("keeps layout, text, field markers and data images", () => {
  const html =
    '<div class="page" data-fit><h1>{{student_name}}</h1><img class="qr" src="{{qr_code}}" alt="QR" /><img src="data:image/png;base64,iVBORw0KGgo=" /></div>';

  expect(sanitise(html)).toEqual({
    html: `<!doctype html>\n${html}`,
    removed: [],
  });
});

test("keeps an inline SVG drawing and its gradient reference", () => {
  const html =
    '<svg viewbox="0 0 10 10"><defs><linearGradient id="g"><stop offset="1" stop-color="#fff"></stop></linearGradient></defs><rect width="10" height="10" fill="url(#g)"></rect></svg>';

  expect(clean(html)).toBe(html);
});

test("removes an external link and a script and says so", () => {
  const { html, removed } = sanitise(
    '<link rel="stylesheet" href="https://fonts.example.test/css"><script>alert(1)</script><p>Hi</p>',
  );

  expect(html).toBe("<!doctype html>\n<p>Hi</p>");
  expect(removed).toEqual([
    { code: "removed-external-resource", detail: "link" },
    { code: "removed-content", detail: "script" },
  ]);
});

test("removes event handlers and external images", () => {
  const { html, removed } = sanitise(
    '<div onclick="go()"><img src="https://img.example.test/a.png" alt="a"></div>',
  );

  expect(html).toBe('<!doctype html>\n<div><img alt="a" /></div>');
  expect(removed).toEqual([
    { code: "removed-content", detail: "onclick" },
    { code: "removed-external-resource", detail: "img" },
  ]);
});

test("keeps only the charset of a meta tag", () => {
  expect(
    clean(
      '<meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://example.test">',
    ),
  ).toBe('<meta charset="utf-8" />');
});

describe("CSS", () => {
  test("keeps page rules, gradients and data URLs", () => {
    const css =
      '@page{size:A4 landscape;margin:0;}.a{background:radial-gradient(circle at 1% 2%, #fff 0 1mm, transparent 2mm);font-family:"Baloo 2";}@media print{.b{background-image:url("data:image/png;base64,iVBORw0KGgo=")!important;}}';

    expect(sanitise(`<style>${css}</style>`)).toEqual({
      html: `<!doctype html>\n<style>${css}</style>`,
      removed: [],
    });
  });

  test("drops @import, @font-face and external url() and says so", () => {
    const { html, removed } = sanitise(
      '<style>@import "https://a.example.test/x.css";@font-face{font-family:x;src:url(https://a.example.test/f.woff)}.a{color:red;background:url(https://a.example.test/b.png)}</style>',
    );

    expect(html).toBe("<!doctype html>\n<style>.a{color:red;}</style>");
    expect(removed).toEqual([
      { code: "removed-external-resource", detail: "@import" },
      { code: "removed-content", detail: "@font-face" },
      { code: "removed-external-resource", detail: "background" },
    ]);
  });

  test("filters a style attribute the same way", () => {
    expect(
      clean(
        '<p style="color: red; behavior: url(x.htc); background: url(//a.example.test/b)">x</p>',
      ),
    ).toBe('<p style="color:red;">x</p>');
  });

  test("drops a style block it cannot parse", () => {
    const { html, removed } = sanitise("<style>.a{color:red</style>x{</style>");

    expect(html).not.toContain("color");
    expect(removed).toContainEqual({
      code: "removed-content",
      detail: "style",
    });
  });

  test.each([
    ["font-family:Comic Sans MS, cursive", 'font-family:"Be Vietnam Pro";'],
    [
      "font:700 12pt/1.4 'Papyrus', serif",
      'font:700 12pt/1.4 "Be Vietnam Pro";',
    ],
    ["font-family:'Nunito', sans-serif", "font-family:'Nunito', sans-serif;"],
    ["font:12pt Baloo 2", "font:12pt Baloo 2;"],
    ["font-family:inherit", "font-family:inherit;"],
  ])("turns %s into %s", (input, expected) => {
    expect(clean(`<style>p{${input}}</style>`)).toBe(
      `<style>p{${expected}}</style>`,
    );
  });

  test("names the font it replaced", () => {
    expect(sanitise('<p style="font-family: Papyrus">x</p>').removed).toEqual([
      { code: "unknown-font", detail: "Papyrus" },
    ]);
  });
});

test("reports each removal once", () => {
  expect(sanitise("<script></script><script></script>").removed).toEqual([
    { code: "removed-content", detail: "script" },
  ]);
});

test("refuses a result over the size limit", () => {
  const grows = "&".repeat(MAX_HTML_BYTES / 2);

  expect(() => sanitise(grows)).toThrow(
    expect.objectContaining({ kind: "too-large" }),
  );
});

test("drops rules nested deeper than a certificate needs", () => {
  const open = "@media print{".repeat(20);
  const { html } = sanitise(
    `<style>${open}a{color:red}${"}".repeat(20)}</style>`,
  );

  expect(html).not.toContain("color");
});
