import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { LIBRARY } from "../library/library.ts";
import { check } from "./check.ts";
import { sanitise } from "./sanitise.ts";

const PAGE = "@page{size:A4 landscape;}";
const QR = ".qr{width:28mm;height:28mm;}";
const NAME = "<div data-fit>{{student_name}}</div>";
const CODE = '<img class="qr" src="{{qr_code}}" alt="">';

const findings = ({ css = PAGE + QR, body = NAME + CODE } = {}) =>
  check(sanitise(`<style>${css}</style><body>${body}</body>`));

test("finds nothing in a complete template", () => {
  expect(findings()).toEqual([]);
});

test.each([
  ["no A4 page size", { css: QR }, "missing-a4", "add-a4-page", undefined],
  [
    "an unknown field",
    { body: `${NAME}${CODE}<p>{{Score}}</p>` },
    "unknown-field",
    "remove-field",
    "Score",
  ],
  [
    "no student name",
    { body: CODE },
    "missing-student-name",
    "add-student-name",
    undefined,
  ],
  [
    "no QR code",
    { body: `${NAME}<p>{{qr_code}}</p>` },
    "missing-qr-code",
    "add-qr-bottom-right",
    undefined,
  ],
  [
    "a removed resource",
    { body: `${NAME}${CODE}<img src="https://a.example.test/b.png">` },
    "removed-external-resource",
    "embed-as-data",
    "img",
  ],
  [
    "removed content",
    { body: `${NAME}${CODE}<script></script>` },
    "removed-content",
    "accept-removal",
    "script",
  ],
  [
    "a font outside the three",
    { css: `${PAGE}${QR}p{font-family:Papyrus}` },
    "unknown-font",
    "use-house-font",
    "Papyrus",
  ],
  [
    "a name without data-fit",
    { body: `<div>{{ student_name }}</div>${CODE}` },
    "name-without-data-fit",
    "add-data-fit",
    undefined,
  ],
  [
    "a name after a closed child",
    { body: `<div data-fit><b>Hi</b> {{student_name}}</div>${CODE}` },
    "name-without-data-fit",
    "add-data-fit",
    undefined,
  ],
])("reports %s", (_, parts, code, fix, detail) => {
  expect(findings(parts)).toEqual([
    detail === undefined ? { code, fix } : { code, fix, detail },
  ]);
});

describe("the QR code size", () => {
  const small = [{ code: "qr-too-small", fix: "resize-qr" }];

  test.each([
    ["a small class rule", { css: `${PAGE}.qr{width:19mm;height:19mm;}` }],
    ["one small side", { css: `${PAGE}.qr{width:28mm;height:1cm;}` }],
    ["no size at all", { css: PAGE }],
    ["a size it cannot judge", { css: `${PAGE}.qr{width:10%;height:10%;}` }],
    [
      "a small inline style",
      {
        body: `${NAME}<img class="qr" style="width:10mm" src="{{qr_code}}">`,
      },
    ],
    [
      "a rule for another element",
      { css: `${PAGE}.qr-frame{width:28mm;height:28mm;}` },
    ],
  ])("is too small with %s", (_, parts) => {
    expect(findings(parts)).toEqual(small);
  });

  test.each([
    ["millimetres", { css: `${PAGE}.qr{width:20mm;height:20mm;}` }],
    ["an id rule", { css: `${PAGE}footer #q{width:1in;height:72pt;}` }],
    ["attributes in pixels", { css: PAGE }],
  ])("is large enough in %s", (_, parts) => {
    const image =
      '<footer><img id="q" class="qr" src="{{qr_code}}" width="80" height="80"></footer>';

    expect(findings({ body: NAME + image, ...parts })).toEqual([]);
  });
});

test("handles the example of US-04", () => {
  const result = check(
    sanitise(
      `<link rel="stylesheet" href="https://fonts.example.test/css"><style>${PAGE}p{font-family:"Lobster"}</style><script>go()</script>${NAME}`,
    ),
  );

  expect(result.map(({ code }) => code)).toEqual([
    "removed-external-resource",
    "removed-content",
    "unknown-font",
    "missing-qr-code",
  ]);
});

test.each(LIBRARY)("finds nothing in the $id library template", ({ id }) => {
  const html = readFileSync(
    new URL(`../library/${id}.html`, import.meta.url),
    "utf8",
  );

  expect(check(sanitise(html))).toEqual([]);
});

// A pattern that backtracks would take far longer than the time limit.
test.each([
  ["a long CSS value", `<style>a{width:${"a".repeat(100_000)}}</style>`],
  ["an unclosed field marker", `<p>{{${" ".repeat(100_000)}x</p>`],
  [
    "many page rules in a string",
    `<style>a{content:"${"@page{".repeat(30_000)}"}</style>`,
  ],
])(
  "checks %s in good time",
  (_, html) => {
    expect(() => check(sanitise(html))).not.toThrow();
  },
  2_000,
);
