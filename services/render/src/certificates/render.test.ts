import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DOCUMENT, fakeBrowser, IMAGE, navigation } from "./fake-browser.ts";
import { render, safeArgs } from "./render.ts";

const FONTS_DIR = fileURLToPath(new URL("../../fonts", import.meta.url));
function renderWith(
  fake: ReturnType<typeof fakeBrowser>,
  format: "png" | "pdf" = "png",
  html = "<!doctype html>\n<p>{{student_name}}</p>",
) {
  return render(html, { student_name: "Nova <b>" }, format, {
    browser: fake.browser,
    fontsDir: FONTS_DIR,
  });
}

describe("render", () => {
  test("turns scripts off and intercepts requests before loading", async () => {
    const fake = fakeBrowser();

    await renderWith(fake);

    expect(fake.argsOf("setJavaScriptEnabled")).toEqual([false]);
    expect(fake.argsOf("setRequestInterception")).toEqual([true]);
    const names = fake.names();
    const loaded = names.indexOf("setContent");
    expect(names.indexOf("setJavaScriptEnabled")).toBeLessThan(loaded);
    expect(names.indexOf("setRequestInterception")).toBeLessThan(loaded);
  });

  test("lets only data URLs through and counts the rest", async () => {
    const fake = fakeBrowser([
      "data:image/png;base64,AA==",
      "http://169.254.169.254/latest/meta-data/",
      "file:///etc/passwd",
      "https://example.test/a.css",
    ]);

    const { blocked } = await renderWith(fake);

    expect(blocked).toBe(3);
    expect(fake.settled).toEqual([
      "continue data:image/png;base64,AA==",
      "abort http://169.254.169.254/latest/meta-data/",
      "abort file:///etc/passwd",
      "abort https://example.test/a.css",
    ]);
  });

  test("answers a refused navigation with nothing, so the page stays", async () => {
    const fake = fakeBrowser([navigation("https://example.test/next")]);

    const { blocked } = await renderWith(fake);

    expect(blocked).toBe(1);
    expect(fake.settled).toEqual(["respond 204 https://example.test/next"]);
  });

  test("loads the filled template with every font inside it", async () => {
    const fake = fakeBrowser();

    await renderWith(fake);

    const content = fake.content();
    expect(content).toContain("<p>Nova &lt;b&gt;</p>");
    expect(content.startsWith("<!doctype html><style>")).toBe(true);
    for (const family of ["Baloo 2", "Be Vietnam Pro", "Nunito"]) {
      expect(content).toContain(`font-family: "${family}"`);
    }
    expect(content).toContain('url("data:font/woff2;base64,');
    expect(content).not.toMatch(/url\("(?!data:)/);
  });

  test("puts the fonts first in a template with no doctype", async () => {
    const fake = fakeBrowser();

    await renderWith(fake, "png", "<p>hi</p>");

    expect(fake.content().startsWith("<style>")).toBe(true);
  });

  test("fits the names before it draws", async () => {
    const fake = fakeBrowser();

    await renderWith(fake);

    const names = fake.names();
    expect(names.indexOf("evaluate")).toBeGreaterThan(
      names.indexOf("setContent"),
    );
    expect(names.indexOf("evaluate")).toBeLessThan(names.indexOf("screenshot"));
  });

  test("returns a PNG of the A4 landscape page", async () => {
    const fake = fakeBrowser();

    const { bytes } = await renderWith(fake, "png");

    expect(bytes).toBe(IMAGE);
    expect(fake.argsOf("setViewport")).toEqual([
      { width: 1123, height: 794, deviceScaleFactor: 2 },
    ]);
  });

  test("returns an A4 landscape PDF measured as printed", async () => {
    const fake = fakeBrowser();

    const { bytes } = await renderWith(fake, "pdf");

    expect(bytes).toBe(DOCUMENT);
    expect(fake.argsOf("emulateMediaType")).toEqual(["print"]);
    expect(fake.argsOf("pdf")).toEqual([
      expect.objectContaining({
        format: "A4",
        landscape: true,
        printBackground: true,
      }),
    ]);
  });

  test("prints at most two pages", async () => {
    const fake = fakeBrowser();

    await renderWith(fake, "pdf");

    expect(fake.argsOf("pdf")).toEqual([
      expect.objectContaining({ pageRanges: "1-2" }),
    ]);
  });

  describe("when the page never finishes loading", () => {
    afterEach(() => vi.useRealTimers());

    test("gives up after 20 seconds and closes its context", async () => {
      vi.useFakeTimers();
      const fake = fakeBrowser([], undefined, true);

      const outcome = expect(renderWith(fake)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(20_000);

      await outcome;
      expect(fake.names().at(-1)).toBe("close");
    });
  });

  test("closes its context when loading fails", async () => {
    const fake = fakeBrowser([], new Error("timed out"));

    await expect(renderWith(fake)).rejects.toThrow("timed out");

    expect(fake.names().at(-1)).toBe("close");
  });

  test("reports the failure, not a context that would not close", async () => {
    const fake = fakeBrowser([], new Error("load failed"), false, "fails");

    await expect(renderWith(fake)).rejects.toThrow("load failed");
  });

  test("reports a failed close after a good render", async () => {
    const fake = fakeBrowser([], undefined, false, "fails");

    await expect(renderWith(fake)).rejects.toThrow("close failed");
  });

  describe("when the context will not close", () => {
    afterEach(() => vi.useRealTimers());

    test("stops waiting for it after 5 seconds", async () => {
      vi.useFakeTimers();
      const fake = fakeBrowser([], new Error("load failed"), false, "hangs");

      const outcome = expect(renderWith(fake)).rejects.toThrow("load failed");
      await vi.advanceTimersByTimeAsync(5_000);

      await outcome;
    });
  });

  describe("the font styles", () => {
    test("are read again after a read that failed", async () => {
      const dir = await mkdtemp(join(tmpdir(), "certqr-fonts-"));
      const withDir = () =>
        render("<p>hi</p>", {}, "png", {
          browser: fakeBrowser().browser,
          fontsDir: dir,
        });
      await expect(withDir()).rejects.toThrow("ENOENT");
      await writeFile(join(dir, "fonts.css"), "p { color: black; }");

      try {
        await expect(withDir()).resolves.toMatchObject({ blocked: 0 });
      } finally {
        await rm(dir, { recursive: true });
      }
    });
  });
});

describe("safeArgs", () => {
  test("keeps the browser's protections on and gives it no network", () => {
    const args = [
      "--no-sandbox",
      "--disable-web-security",
      "--allow-running-insecure-content",
      "--no-zygote",
    ];

    expect(safeArgs(args)).toEqual([
      "--no-sandbox",
      "--no-zygote",
      "--proxy-server=http://127.0.0.1:9",
      "--proxy-bypass-list=<-loopback>",
    ]);
  });
});
