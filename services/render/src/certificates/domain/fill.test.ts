import { describe, expect, test } from "vitest";
import { FIELD as API_FIELD } from "../../../../api/src/templates/domain/template.ts";
import { FIELD, fill } from "./fill.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgo=";

// The renderer keeps its own copy so its bundle holds no API source (depcruise
// enforces that). This is the one place the two meet, so they cannot drift.
test("reads fields the way the API's template check does", () => {
  expect(FIELD.source).toBe(API_FIELD.source);
  expect(FIELD.flags).toBe(API_FIELD.flags);
});

describe("fill", () => {
  test("puts a value where its field is, with or without spaces", () => {
    const html = "<p>{{student_name}}</p><p>{{ student_name }}</p>";

    expect(fill(html, { student_name: "Nova" })).toBe("<p>Nova</p><p>Nova</p>");
  });

  test("escapes a value in text and in attributes", () => {
    const html = '<p title="{{course_name}}">{{course_name}}</p>';
    const escaped = "&lt;img src=x&gt; &amp; &quot;a&quot; &#39;b&#39;";

    expect(fill(html, { course_name: `<img src=x> & "a" 'b'` })).toBe(
      `<p title="${escaped}">${escaped}</p>`,
    );
  });

  test("never reads a value as a field", () => {
    const values = { student_name: "{{teacher_name}}", teacher_name: "Orion" };

    expect(fill("{{student_name}}", values)).toBe("{{teacher_name}}");
  });

  test("leaves a field with no value empty, inherited names too", () => {
    expect(fill("[{{skills}}{{constructor}}{{__proto__}}]", {})).toBe("[]");
  });

  test.each(["org_logo", "qr_code"])("accepts a data image for %s", (field) => {
    expect(fill(`<img src="{{${field}}}">`, { [field]: PIXEL })).toBe(
      `<img src="${PIXEL}">`,
    );
  });

  test.each([
    "https://example.test/logo.png",
    "file:///etc/passwd",
    "data:text/html;base64,PGI+",
    "data:image/svg+xml;base64,PHN2Zz4=",
    `${PIXEL}" onerror="x`,
  ])("refuses %s as an image", (value) => {
    expect(() => fill('<img src="{{org_logo}}">', { org_logo: value })).toThrow(
      "invalid",
    );
  });
});
