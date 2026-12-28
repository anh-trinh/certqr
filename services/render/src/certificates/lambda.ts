// The Lambda entry: wires both handlers to AWS and to the bundled Chromium.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { createHandler, createRenderer } from "./handler.ts";
import { dynamoRecords } from "./records.ts";
import { safeArgs } from "./render.ts";
import { createIssueWorker, type QueueEvent } from "./worker.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

// A broken Chromium must fail inside the function's 30 seconds, not run into them.
const LAUNCH_TIMEOUT_MS = 15_000;

const templates = required("TEMPLATES_BUCKET");
const files = required("FILES_BUCKET");
const table = required("TABLE_NAME");
const s3 = new S3Client({});

const dependencies = {
  // The role has no s3:ListBucket, so a key that is not there fails with
  // AccessDenied, not NoSuchKey. That is deliberate.
  readTemplate: async (key: string) => {
    const { Body } = await s3.send(
      new GetObjectCommand({ Bucket: templates, Key: key }),
    );
    if (!Body) throw new Error(`template ${key} is empty`);
    return Body.transformToString();
  },
  // Only certs/*.pdf: the role can read nothing else in the files bucket.
  readFile: async (key: string) => {
    const { Body } = await s3.send(
      new GetObjectCommand({ Bucket: files, Key: key }),
    );
    if (!Body) throw new Error(`file ${key} is empty`);
    return Body.transformToByteArray();
  },
  writeFile: async (key: string, bytes: Uint8Array, contentType: string) => {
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
};

const renderPage = createRenderer(dependencies);
const renderRequest = createHandler(dependencies, renderPage);
const issueFromQueue = createIssueWorker({
  ...dependencies,
  renderPage,
  records: dynamoRecords(new DynamoDBClient({}), table),
  now: () => new Date(),
});

// Only the queue's event source sends Records; a direct request has none.
export const handler = async (event: unknown) =>
  Array.isArray((event as Partial<QueueEvent> | null)?.Records)
    ? issueFromQueue(event as QueueEvent)
    : renderRequest(event);
