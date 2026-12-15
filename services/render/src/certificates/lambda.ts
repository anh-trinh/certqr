// The Lambda entry: wires the handler to S3 and to the bundled Chromium.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { createHandler } from "./handler.ts";
import { safeArgs } from "./render.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

// A broken Chromium must fail inside the function's 30 seconds, not run into them.
const LAUNCH_TIMEOUT_MS = 15_000;

const templates = required("TEMPLATES_BUCKET");
const files = required("FILES_BUCKET");
const s3 = new S3Client({});

export const handler = createHandler({
  // The role has no s3:ListBucket, so a key that is not there fails with
  // AccessDenied, not NoSuchKey. That is deliberate.
  readTemplate: async (key) => {
    const { Body } = await s3.send(
      new GetObjectCommand({ Bucket: templates, Key: key }),
    );
    if (!Body) throw new Error(`template ${key} is empty`);
    return Body.transformToString();
  },
  writeFile: async (key, bytes, contentType) => {
    await s3.send(
      new PutObjectCommand({
        Bucket: files,
        Key: key,
        Body: bytes,
        ContentType: contentType,
      }),
    );
  },
  launch: async () =>
    puppeteer.launch({
      args: await puppeteer.defaultArgs({
        args: safeArgs(chromium.args),
        headless: "shell",
      }),
      executablePath: await chromium.executablePath(),
      headless: "shell",
      timeout: LAUNCH_TIMEOUT_MS,
    }),
  newId: randomUUID,
  // The bundle puts the fonts beside the code.
  fontsDir: join(required("LAMBDA_TASK_ROOT"), "fonts"),
});
