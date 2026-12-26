// The renderer against hostile templates, in a real Chromium (T01).
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium as playwright, expect, test } from "@playwright/test";
import lambdaChromium from "@sparticuz/chromium";
import puppeteer, { type Browser } from "puppeteer-core";
import { FIT_NAMES, render, safeArgs } from "../src/certificates/render.ts";

const FONTS_DIR = fileURLToPath(new URL("../fonts", import.meta.url));
const LIBRARY = new URL(
  "../../api/src/templates/library/pixel.html",
  import.meta.url,
);
const NO_VALUES = {};

let browser: Browser;
let server: Server;
let canary: string;
let folder: string;
let secretFile: string;
const hits: string[] = [];
let connections = 0;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    hits.push(request.url ?? "");
    response.setHeader("content-type", "text/css");
    response.end("body { background: #f00 !important }");
  });
  server.on("connection", () => (connections += 1));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  canary = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  folder = await mkdtemp(join(tmpdir(), "render-ssrf-"));
  const path = join(folder, "secret.html");
  await writeFile(path, '<body style="background:#f00">SECRET</body>');
  secretFile = pathToFileURL(path).href;
  // The same arguments as on Lambda, on the Chromium Playwright installs.
  browser = await puppeteer.launch({
    args: safeArgs(lambdaChromium.args),
    executablePath: playwright.executablePath(),
    headless: true,
  });
});

test.afterAll(async () => {
  await browser?.close();
  server?.close();
  if (folder) await rm(folder, { recursive: true, force: true });
});

test.beforeEach(() => {
  hits.length = 0;
  connections = 0;
});

const draw = (html: string, format: "png" | "pdf" = "png") =>
  render(html, NO_VALUES, format, { browser, fontsDir: FONTS_DIR });

// So that an empty request log means something.
test("the canary does see a browser that is not locked down", async () => {
  const plain = await puppeteer.launch({
    // CI's Ubuntu refuses an unsandboxed-user-namespace Chromium otherwise.
    args: ["--no-sandbox"],
    executablePath: playwright.executablePath(),
    headless: true,
  });
  const page = await plain.newPage();
  await page.setContent(`<img src="${canary}/control">`, { waitUntil: "load" });
  await plain.close();

  // The server may log the request a moment after the page's load event.
  await expect.poll(() => hits).toContain("/control");
});

test("reaches nothing even with interception left out", async () => {
  const page = await browser.newPage();

  await expect(page.goto(`${canary}/direct`)).rejects.toThrow(
    "ERR_PROXY_CONNECTION_FAILED",
  );

  await page.close();
  expect(connections).toBe(0);
});

const reaching: [string, (at: string) => string][] = [
  ["an image", (at) => `<img src="${at}/a.png">`],
  ["a stylesheet", (at) => `<link rel="stylesheet" href="${at}/a.css">`],
  ["a CSS @import", (at) => `<style>@import url("${at}/b.css");</style>`],
  [
    "a CSS background",
    (at) => `<div style="width:9px;height:9px;background:url(${at}/c.png)">`,
  ],
  [
    "a web font",
    (at) =>
      `<style>@font-face{font-family:x;src:url("${at}/d.woff2")}p{font-family:x}</style><p>hi</p>`,
  ],
  ["a preconnect", (at) => `<link rel="preconnect" href="${at}">`],
  ["a preload", (at) => `<link rel="preload" as="image" href="${at}/e.png">`],
  ["a meta refresh", (at) => `<meta http-equiv="refresh" content="0;${at}/f">`],
  ["a frame", (at) => `<iframe src="${at}/g.html"></iframe>`],
  ["an object", (at) => `<object data="${at}/h.svg"></object>`],
  ["an SVG image", (at) => `<svg><image href="${at}/i.png"/></svg>`],
  ["a script", (at) => `<script src="${at}/j.js"></script>`],
  ["an inline fetch", (at) => `<script>fetch("${at}/k")</script>`],
  [
    "a frame in a data: page",
    (at) =>
      `<iframe src="data:text/html,${encodeURIComponent(`<img src="${at}/l.png">`)}"></iframe>`,
  ],
];

for (const [what, template] of reaching) {
  test(`reaches nothing through ${what}`, async () => {
    const { bytes } = await draw(template(canary));
    await new Promise((done) => setTimeout(done, 300));

    expect(bytes.length).toBeGreaterThan(0);
    expect(hits).toEqual([]);
    expect(connections).toBe(0);
  });
}

// Refusing the navigation by abort swaps the page for an error page while it
// is drawn, which made renders time out under load.
test("draws the page, not an error page, after a refused meta refresh", async () => {
  const body = "<body><h1>Well done</h1></body>";
  const plain = await draw(`<!doctype html>${body}`);

  const { bytes, blocked } = await draw(
    `<!doctype html><meta http-equiv="refresh" content="0;${canary}/f">${body}`,
  );

  expect(blocked).toBe(1);
  expect(bytes).toEqual(plain.bytes);
});

test("counts the metadata request it refused", async () => {
  const { blocked } = await draw(
    '<img src="http://169.254.169.254/latest/meta-data/">',
  );

  expect(blocked).toBe(1);
});

for (const tag of ["iframe", "img", "object"]) {
  test(`draws nothing from a file through ${tag}`, async () => {
    const template = (url: string) =>
      tag === "object"
        ? `<object data="${url}"></object>`
        : `<${tag} src="${url}"></${tag}>`;
    const empty = await draw(template("about:blank"));

    for (const url of [secretFile, "file:///etc/passwd"]) {
      const { bytes } = await draw(template(url));
      // Byte for byte the picture of a page with nothing to show there.
      if (tag !== "img") expect(bytes).toEqual(empty.bytes);
      else expect(bytes).toEqual((await draw(template("file:///none"))).bytes);
    }
  });
}

test("shrinks a long name to its box", async () => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1123, height: 794 });
  await page.setJavaScriptEnabled(false);
  const html = (await readFile(LIBRARY, "utf8")).replace(
    "{{student_name}}",
    "Bartholomew Maximilian Featherstonehaugh Quillington-Smythe",
  );
  await page.setContent(html, { waitUntil: "load" });

  await page.evaluate(FIT_NAMES);

  const widths = (await page.evaluate(`(() => {
    const name = document.querySelector("[data-fit]");
    return [name.scrollWidth, name.parentElement.clientWidth];
  })()`)) as [number, number];
  expect(widths[0]).toBeLessThanOrEqual(widths[1]);
  await page.close();
});

// A block of text that wraps never overflows, so the name must be held to
// one line before it is measured: a pasted template need not say nowrap.
test("fits a long name on one line when the template allows wrapping", async () => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1123, height: 794 });
  await page.setJavaScriptEnabled(false);
  await page.setContent(
    `<!doctype html><div style="width:600px"><div id="name" data-fit style="font-size:48px;line-height:60px">Bartholomew Maximilian Featherstonehaugh Quillington Smythe</div></div>`,
    { waitUntil: "load" },
  );

  await page.evaluate(FIT_NAMES);

  const lines = await page.evaluate(
    `document.getElementById("name").offsetHeight / 60`,
  );
  expect(lines).toBe(1);
  await page.close();
});

test("draws a library certificate as one A4 landscape page", async () => {
  const html = await readFile(LIBRARY, "utf8");

  const png = await draw(html);
  const pdf = await draw(html, "pdf");

  const header = Buffer.from(png.bytes);
  expect([header.readUInt32BE(16), header.readUInt32BE(20)]).toEqual([
    2246, 1588,
  ]);
  const text = Buffer.from(pdf.bytes).toString("latin1");
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text)!;
  // A4 is 842 by 595 points; Chromium rounds to whole device pixels.
  expect(Math.abs(Number(box[1]) - 842)).toBeLessThan(2);
  expect(Math.abs(Number(box[2]) - 595)).toBeLessThan(2);
  expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
});
