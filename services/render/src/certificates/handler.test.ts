import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { fakeBrowser, IMAGE } from "./fake-browser.ts";
import { createHandler } from "./handler.ts";

const FONTS_DIR = fileURLToPath(new URL("../../fonts", import.meta.url));
const EVENT = {
  templateKey: "library/pixel.html",
  values: { student_name: "Nova" },
  format: "png",
};

function setUp() {
  const fake = fakeBrowser(["http://169.254.169.254/"]);
  const read: string[] = [];
  const written: unknown[][] = [];
  let launched = 0;
  const handler = createHandler({
    readTemplate: async (key) => {
      read.push(key);
      return "<p>{{student_name}}</p>";
    },
    writeFile: async (...args) => void written.push(args),
    launch: async () => {
      launched += 1;
      return fake.browser;
    },
    newId: () => "id-1",
    fontsDir: FONTS_DIR,
  });
  return { handler, fake, read, written, launches: () => launched };
}

describe("render handler", () => {
  test("renders the stored template and writes the file", async () => {
    const { handler, fake, read, written } = setUp();

    const result = await handler(EVENT);

    expect(result).toEqual({ key: "renders/id-1.png", bytes: 1, blocked: 1 });
    expect(read).toEqual(["library/pixel.html"]);
    expect(written).toEqual([["renders/id-1.png", IMAGE, "image/png"]]);
    expect(fake.content()).toContain("<p>Nova</p>");
  });

  test("names a PDF as one", async () => {
    const { handler, written } = setUp();

    const { key } = await handler({ ...EVENT, format: "pdf" });

    expect(key).toBe("renders/id-1.pdf");
    expect(written[0]![2]).toBe("application/pdf");
  });

  test("writes a preview under previews/, which expires in a day", async () => {
    const { handler, written } = setUp();

    const { key } = await handler({ ...EVENT, prefix: "previews" });

    expect(key).toBe("previews/id-1.png");
    expect(written[0]![0]).toBe("previews/id-1.png");
  });

  test("keeps the browser for the next render", async () => {
    const { handler, launches } = setUp();

    await handler(EVENT);
    await handler(EVENT);

    expect(launches()).toBe(1);
  });

  test("starts a new browser when the last one has gone", async () => {
    const { handler, fake, launches } = setUp();
    await handler(EVENT);
    Object.assign(fake.browser, { connected: false });

    await handler(EVENT);

    expect(launches()).toBe(2);
  });

  test("closes a browser whose render failed and starts a new one", async () => {
    const broken = fakeBrowser([], new Error("render timed out"));
    const sound = fakeBrowser();
    const browsers = [broken, sound];
    const handler = createHandler({
      readTemplate: async () => "<p>{{student_name}}</p>",
      writeFile: async () => undefined,
      launch: async () => browsers.shift()!.browser,
      newId: () => "id-1",
      fontsDir: FONTS_DIR,
    });

    await expect(handler(EVENT)).rejects.toThrow("render timed out");
    const result = await handler(EVENT);

    expect(broken.names()).toContain("closeBrowser");
    expect(result.key).toBe("renders/id-1.png");
    expect(sound.names()).toContain("screenshot");
  });

  test.each([
    ["no event", null],
    ["a key outside the templates", { ...EVENT, templateKey: "web/a.html" }],
    ["a climbing key", { ...EVENT, templateKey: "library/../web/a.html" }],
    ["a key that is not HTML", { ...EVENT, templateKey: "library/a.json" }],
    ["another format", { ...EVENT, format: "svg" }],
    ["a prefix the role cannot write", { ...EVENT, prefix: "workspace" }],
    ["a climbing prefix", { ...EVENT, prefix: "previews/../x" }],
    ["no values", { ...EVENT, values: undefined }],
    ["a value that is not text", { ...EVENT, values: { skills: 1 } }],
    ["a list of values", { ...EVENT, values: ["Nova"] }],
    [
      "values over a megabyte",
      { ...EVENT, values: { student_name: "x".repeat(1_048_577) } },
    ],
  ])("refuses %s before reading anything", async (_, event) => {
    const { handler, read, launches } = setUp();

    await expect(handler(event)).rejects.toThrow("invalid");

    expect(read).toEqual([]);
    expect(launches()).toBe(0);
  });
});
