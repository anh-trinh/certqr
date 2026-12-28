import type { Browser } from "puppeteer-core";
import { DomainError } from "../shared/domain/errors.ts";
import { render, type Format, type Rendered } from "./render.ts";

export interface HandlerDependencies {
  readTemplate: (key: string) => Promise<string>;
  writeFile: (
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Promise<void>;
  launch: () => Promise<Browser>;
  newId: () => string;
  fontsDir: string;
}

export interface RenderResult {
  key: string;
  bytes: number;
  blocked: number;
}

// Each prefix has its own lifecycle and its own write grant.
const PREFIXES = ["renders", "previews"] as const;
type Prefix = (typeof PREFIXES)[number];

interface RenderRequest {
  templateKey: string;
  values: Record<string, string>;
  format: Format;
  prefix: Prefix;
}

// Only stored templates, and no ".." to climb out of them.
const TEMPLATE_KEY = /^(library|workspace)\/([\w-]+\/)*[\w-]+\.html$/;
const MAX_VALUES_BYTES = 1_048_576;
const CONTENT_TYPES: Record<Format, string> = {
  png: "image/png",
  pdf: "application/pdf",
};

function isValues(input: unknown): input is Record<string, string> {
  if (typeof input !== "object" || input === null) return false;
  if (Array.isArray(input)) return false;
  const texts: unknown[] = Object.values(input);
  if (!texts.every((value): value is string => typeof value === "string")) {
    return false;
  }
  // The template cap (T14) does not bound the filled page; this does.
  const size = texts.reduce<number>(
    (total, text) => total + Buffer.byteLength(text as string),
    0,
  );
  return size <= MAX_VALUES_BYTES;
}

function parseRequest(event: unknown): RenderRequest {
  const {
    templateKey,
    values,
    format,
    prefix = "renders",
  } = (event ?? {}) as Record<string, unknown>;
  if (
    typeof templateKey !== "string" ||
    !TEMPLATE_KEY.test(templateKey) ||
    (format !== "png" && format !== "pdf") ||
    !PREFIXES.some((allowed) => allowed === prefix) ||
    !isValues(values)
  ) {
    throw new DomainError("invalid");
  }
  return { templateKey, values, format, prefix: prefix as Prefix };
}

// One browser for both entries, the direct request and the issue queue.
export function createRenderer({
  launch,
  fontsDir,
}: Pick<HandlerDependencies, "launch" | "fontsDir">) {
  // Kept while the container is warm: starting it is the slow part.
  let browser: Browser | undefined;

  return async (
    html: string,
    values: Record<string, string>,
    format: Format,
  ): Promise<Rendered> => {
    const current = browser?.connected ? browser : (browser = await launch());
    try {
      return await render(html, values, format, {
        browser: current,
        fontsDir,
      });
    } catch (error) {
      // A browser that failed once may be stuck: close it and start afresh. The
      // render's error is the one to report, not one from closing.
      browser = undefined;
      await current.close().catch(() => undefined);
      throw error;
    }
  };
}

export function createHandler(
  dependencies: HandlerDependencies,
  renderPage = createRenderer(dependencies),
) {
  const { readTemplate, writeFile, newId } = dependencies;

  return async (event: unknown): Promise<RenderResult> => {
    const { templateKey, values, format, prefix } = parseRequest(event);
    const html = await readTemplate(templateKey);
    const { bytes, blocked } = await renderPage(html, values, format);
    const key = `${prefix}/${newId()}.${format}`;
    await writeFile(key, bytes, CONTENT_TYPES[format]);
    return { key, bytes: bytes.length, blocked };
  };
}
