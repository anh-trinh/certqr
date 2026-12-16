import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FIELD, fill } from "../src/templates/fill.ts";

describe("fill", () => {
  test("puts each value where its field is, in one pass", () => {
    expect(
      fill("<p>{{ student_name }} - {{course_name}}</p>", {
        student_name: "Ada",
        course_name: "{{student_name}}",
      }),
    ).toBe("<p>Ada - {{student_name}}</p>");
  });

  // The same five characters the renderer escapes (T05).
  test("escapes markup in a value so it shows as text", () => {
    expect(
      fill("<p>{{student_name}}</p>", {
        student_name: `<img src=x onerror="a('b')">&`,
      }),
    ).toBe("<p>&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;</p>");
  });

  test("leaves a field with no value empty", () => {
    expect(fill("<p>{{org_logo}}</p>", {})).toBe("<p></p>");
  });

  test("does not read a value from the object's prototype", () => {
    expect(fill("{{constructor}}{{__proto__}}", {})).toBe("");
  });

  test("keeps a value inside a quoted attribute", () => {
    expect(
      fill('<a title="{{student_name}}">x</a>', {
        student_name: '" onmouseover="alert(1)',
      }),
    ).toBe('<a title="&quot; onmouseover=&quot;alert(1)">x</a>');
  });

  test("finds a field with or without spaces inside the braces", () => {
    expect(fill("{{a}}{{ a }}{{  a  }}", { a: "x" })).toBe("xxx");
  });

  test("leaves a malformed field as it is", () => {
    expect(fill("{{A}}{{a-b}}{ {a} }", { a: "x", A: "y" })).toBe(
      "{{A}}{{a-b}}{ {a} }",
    );
  });
});

// The web bundle cannot import the API, so the pattern is checked as source.
test("uses the same field pattern as the API and the renderer", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");

  expect(
    read("../../../services/api/src/templates/domain/template.ts"),
  ).toContain(`export const FIELD = ${String(FIELD)};`);
  expect(
    read("../../../services/render/src/certificates/domain/fill.ts"),
  ).toContain(`export const FIELD = ${String(FIELD)};`);
});
