import type { Browser } from "puppeteer-core";
import { DomainError } from "../../../api/src/shared/domain/errors.ts";
import { render, type Format } from "./render.ts";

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

interface RenderRequest {
  templateKey: string;
  values: Record<string, string>;
  format: Format;
}

// Only stored templates, and no ".." to climb out of them.
const TEMPLATE_KEY = /^(library|workspace)\/([\w-]+\/)*[\w-]+\.html$/;
const CONTENT_TYPES: Record<Format, string> = {
  png: "image/png",
  pdf: "application/pdf",
};

function isValues(input: unknown): input is Record<string, string> {
  if (typeof input !== "object" || input === null) return false;
  if (Array.isArray(input)) return false;
  return Object.values(input).every((value) => typeof value === "string");
}

function parseRequest(event: unknown): RenderRequest {
  const { templateKey, values, format } = (event ?? {}) as Record<
    string,
    unknown
  >;
  if (
    typeof templateKey !== "string" ||
    !TEMPLATE_KEY.test(templateKey) ||
    (format !== "png" && format !== "pdf") ||
    !isValues(values)
  ) {
    throw new DomainError("invalid");
  }
  return { templateKey, values, format };
}

export function createHandler(dependencies: HandlerDependencies) {
  const { readTemplate, writeFile, launch, newId, fontsDir } = dependencies;
  // Kept while the container is warm: starting it is the slow part.
  let browser: Browser | undefined;

  return async (event: unknown): Promise<RenderResult> => {
    const { templateKey, values, format } = parseRequest(event);
    const html = await readTemplate(templateKey);
    if (!browser?.connected) browser = await launch();
    const { bytes, blocked } = await render(html, values, format, {
      browser,
      fontsDir,
    });
    const key = `renders/${newId()}.${format}`;
    await writeFile(key, bytes, CONTENT_TYPES[format]);
    return { key, bytes: bytes.length, blocked };
  };
}
