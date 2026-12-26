import type { Browser } from "puppeteer-core";

export const IMAGE = Uint8Array.of(1);
export const DOCUMENT = Uint8Array.of(2);

type Listener = (request: unknown) => void;

// A request for a page to navigate to, as a meta refresh makes.
export const navigation = (url: string) => ({ url, isNavigation: true });

// Stands in for Chromium: it records what it is asked and asks for `requests`.
export function fakeBrowser(
  requests: (string | ReturnType<typeof navigation>)[] = [],
  failure?: Error,
  hangs = false,
  closing?: "fails" | "hangs",
) {
  const calls: [string, ...unknown[]][] = [];
  const settled: string[] = [];
  let listener: Listener = () => undefined;
  const record =
    (name: string, result?: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return result;
    };
  const frame = {};
  const page = {
    setViewport: record("setViewport"),
    setJavaScriptEnabled: record("setJavaScriptEnabled"),
    setRequestInterception: record("setRequestInterception"),
    emulateMediaType: record("emulateMediaType"),
    mainFrame: () => frame,
    on: (_: string, added: Listener) => void (listener = added),
    setContent: async (...args: unknown[]) => {
      calls.push(["setContent", ...args]);
      if (failure) throw failure;
      if (hangs) await new Promise(() => undefined);
      for (const entry of requests) {
        const { url, isNavigation } =
          typeof entry === "string"
            ? { url: entry, isNavigation: false }
            : entry;
        listener({
          url: () => url,
          isNavigationRequest: () => isNavigation,
          frame: () => page.mainFrame(),
          respond: async (answer: { status: number }) =>
            void settled.push(`respond ${answer.status} ${url}`),
          continue: async () => void settled.push(`continue ${url}`),
          abort: async () => void settled.push(`abort ${url}`),
        });
      }
    },
    evaluate: record("evaluate"),
    screenshot: record("screenshot", IMAGE),
    pdf: record("pdf", DOCUMENT),
  };
  const context = {
    newPage: record("newPage", page),
    close: async () => {
      calls.push(["close"]);
      if (closing === "fails") throw new Error("close failed");
      if (closing === "hangs") await new Promise(() => undefined);
    },
  };
  const browser = {
    connected: true,
    createBrowserContext: async () => context,
    close: record("closeBrowser"),
  };
  const argsOf = (name: string) =>
    calls.find(([called]) => called === name)?.slice(1);
  return {
    browser: browser as unknown as Browser,
    names: () => calls.map(([name]) => name),
    argsOf,
    content: () => argsOf("setContent")![0] as string,
    settled,
  };
}
