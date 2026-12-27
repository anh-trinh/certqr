import { expect, test } from "vitest";
import { ACTIVE, HOSTILE } from "./hostile-corpus.ts";
import { sanitise } from "./sanitise.ts";

test.each(HOSTILE)("makes %s inert", (_, html) => {
  const once = sanitise(html).html;

  expect(once).not.toMatch(ACTIVE);
  expect(sanitise(once).html).toBe(once);
});

test("leaves escaped markup as text", () => {
  expect(sanitise("<p>&amp;lt;script&amp;gt;</p>").html).toContain(
    "<p>&amp;lt;script&amp;gt;</p>",
  );
});
