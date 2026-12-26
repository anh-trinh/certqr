import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  Browser,
  BrowserContext,
  HTTPRequest,
  Page,
} from "puppeteer-core";
import { fill } from "./domain/fill.ts";

export type Format = "png" | "pdf";

export interface RenderDependencies {
  browser: Browser;
  fontsDir: string;
}

export interface Rendered {
  bytes: Uint8Array;
  // Requests the template asked for and did not get.
  blocked: number;
}

// A4 landscape at 96 dpi; the PNG has twice the pixels, for print.
const VIEWPORT = { width: 1123, height: 794, deviceScaleFactor: 2 };
const LOAD_TIMEOUT_MS = 10_000;
// The whole render, so a page that never settles cannot hold the function.
const RENDER_TIMEOUT_MS = 20_000;
const CLOSE_TIMEOUT_MS = 5_000;
// The most pages a certificate may print (T14).
const MAX_PDF_PAGES = "1-2";

// Our script, run through the debugger, so it works with page scripts off. A
// string, because this package compiles without the DOM types.
export const FIT_NAMES = `(async () => {
  await document.fonts.ready;
  for (const element of document.querySelectorAll("[data-fit]")) {
    // Text that wraps never overflows, so hold the name to one line first.
    element.style.setProperty("white-space", "nowrap", "important");
    const parent = element.parentElement;
    const around = getComputedStyle(parent);
    const room = parent.clientWidth - parseFloat(around.paddingLeft) - parseFloat(around.paddingRight);
    let size = parseFloat(getComputedStyle(element).fontSize);
    const isWide = () => (room > 0 && element.offsetWidth > room) || (element.clientWidth > 0 && element.scrollWidth > element.clientWidth);
    while (size > 8 && isWide()) {
      size -= 1;
      element.style.setProperty("font-size", size + "px", "important");
    }
  }
})()`;

const fontStyles = new Map<string, Promise<string>>();

// The house fonts as data URLs, the only kind of address a page may load.
async function readFontStyle(dir: string): Promise<string> {
  const css = await readFile(join(dir, "fonts.css"), "utf8");
  const files = [
    ...new Set([...css.matchAll(/url\("([\w.-]+)"\)/g)].map((m) => m[1]!)),
  ];
  const urls = new Map(
    await Promise.all(
      files.map(async (file) => {
        const bytes = await readFile(join(dir, file));
        const url = `data:font/woff2;base64,${bytes.toString("base64")}`;
        return [file, url] as const;
      }),
    ),
  );
  const inlined = css.replace(
    /url\("([\w.-]+)"\)/g,
    (_, file: string) => `url("${urls.get(file)!}")`,
  );
  return `<style>${inlined}</style>`;
}

function fontStyle(dir: string): Promise<string> {
  const known = fontStyles.get(dir);
  if (known) return known;
  const style = readFontStyle(dir);
  fontStyles.set(dir, style);
  // A failed read is not kept, so the next render tries again.
  void style.catch(() => fontStyles.delete(dir));
  return style;
}

// After the doctype: before it, the page would draw in quirks mode.
function withFonts(html: string, style: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype}${style}${html.slice(doctype.length)}`;
}

// Aborting a navigation (a meta refresh) swaps the page for an error page while
// it is drawn. A 204 leaves the page where it is, and still gives nothing.
function isMainFrameNavigation(request: HTTPRequest, page: Page): boolean {
  return request.isNavigationRequest() && request.frame() === page.mainFrame();
}

// Scripts off and every address but data: refused, before any HTML loads.
async function lockDown(page: Page, onBlocked: () => void): Promise<void> {
  await page.setJavaScriptEnabled(false);
  await page.setRequestInterception(true);
  page.on("request", (request: HTTPRequest) => {
    const isData = request.url().startsWith("data:");
    if (!isData) onBlocked();
    // It fails only for a page already closed. A request left open would
    // instead time out the load, which does surface.
    const answer = isData
      ? request.continue()
      : isMainFrameNavigation(request, page)
        ? request.respond({ status: 204 })
        : request.abort();
    void answer.catch(() => undefined);
  });
}

async function draw(page: Page, format: Format): Promise<Uint8Array> {
  if (format === "png") return page.screenshot({ type: "png" });
  return page.pdf({
    format: "A4",
    landscape: true,
    printBackground: true,
    pageRanges: MAX_PDF_PAGES,
    timeout: LOAD_TIMEOUT_MS,
  });
}

async function drawIn(
  context: BrowserContext,
  html: string,
  format: Format,
): Promise<Rendered> {
  const page = await context.newPage();
  let blocked = 0;
  await page.setViewport(VIEWPORT);
  await lockDown(page, () => (blocked += 1));
  // Names must be measured in the media they are drawn in.
  if (format === "pdf") await page.emulateMediaType("print");
  await page.setContent(html, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
  await page.evaluate(FIT_NAMES);
  return { bytes: await draw(page, format), blocked };
}

// Bounded, so a context that will not close cannot hold the function.
async function closeWithin(context: BrowserContext): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, CLOSE_TIMEOUT_MS);
  });
  try {
    await Promise.race([context.close(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

export async function render(
  templateHtml: string,
  values: Record<string, string>,
  format: Format,
  { browser, fontsDir }: RenderDependencies,
): Promise<Rendered> {
  const html = withFonts(fill(templateHtml, values), await fontStyle(fontsDir));
  // Its own context, so nothing is left over for the next certificate.
  const context = await browser.createBrowserContext();
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("render timed out")),
      RENDER_TIMEOUT_MS,
    );
  });
  let rendered: Rendered;
  try {
    rendered = await Promise.race([drawIn(context, html, format), expired]);
  } catch (error) {
    // Closing also ends work the race left behind. The failure is the news: the
    // handler closes the whole browser after it, so a context that will not
    // close goes with it.
    await closeWithin(context).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timer);
  }
  await closeWithin(context);
  return rendered;
}

// Chromium's Lambda arguments turn these protections off; we keep them on.
const INSECURE_ARGS = new Set([
  "--disable-web-security",
  "--allow-running-insecure-content",
]);
// Interception comes too late for the socket Chromium opens ahead of a frame
// or a redirect. A proxy that is not there leaves it nowhere to connect, and
// <-loopback> stops local and link-local addresses skipping the proxy.
const NO_NETWORK_ARGS = [
  "--proxy-server=http://127.0.0.1:9",
  "--proxy-bypass-list=<-loopback>",
];

export function safeArgs(args: string[]): string[] {
  return [...args.filter((arg) => !INSECURE_ARGS.has(arg)), ...NO_NETWORK_ARGS];
}
