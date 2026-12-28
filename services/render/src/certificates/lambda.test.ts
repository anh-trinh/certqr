import { fileURLToPath } from "node:url";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { afterAll, expect, test, vi } from "vitest";
import { fakeBrowser } from "./fake-browser.ts";

const fake = fakeBrowser();
const launched: Record<string, unknown>[] = [];
const sent: unknown[] = [];

vi.mock("@sparticuz/chromium", () => ({
  default: {
    args: ["--no-sandbox", "--disable-web-security"],
    executablePath: async () => "/tmp/chromium",
  },
}));
vi.mock("puppeteer-core", () => ({
  default: {
    defaultArgs: ({ args }: { args: string[] }) => args,
    launch: async (options: Record<string, unknown>) => {
      launched.push(options);
      return fake.browser;
    },
  },
}));
const send = vi.spyOn(S3Client.prototype, "send");
send.mockImplementation(async (command: unknown) => {
  sent.push(command);
  return { Body: { transformToString: async () => "<p>hi</p>" } };
});

vi.stubEnv("TEMPLATES_BUCKET", "templates-test");
vi.stubEnv("FILES_BUCKET", "files-test");
vi.stubEnv("TABLE_NAME", "table-test");
// The folder that holds fonts/, as the bundle lays it out.
vi.stubEnv(
  "LAMBDA_TASK_ROOT",
  fileURLToPath(new URL("../..", import.meta.url)),
);
const { handler } = await import("./lambda.ts");
afterAll(() => {
  vi.unstubAllEnvs();
  send.mockRestore();
});

test("reads and writes its buckets and keeps web security on", async () => {
  const { key } = (await handler({
    templateKey: "library/pixel.html",
    values: {},
    format: "png",
  })) as { key: string };

  expect(launched).toEqual([
    {
      args: [
        "--no-sandbox",
        "--proxy-server=http://127.0.0.1:9",
        "--proxy-bypass-list=<-loopback>",
      ],
      executablePath: "/tmp/chromium",
      headless: "shell",
      timeout: 15_000,
    },
  ]);
  const [read, write] = sent as [GetObjectCommand, PutObjectCommand];
  expect(read).toBeInstanceOf(GetObjectCommand);
  expect(read.input).toEqual({
    Bucket: "templates-test",
    Key: "library/pixel.html",
  });
  expect(write).toBeInstanceOf(PutObjectCommand);
  expect(write.input).toMatchObject({
    Bucket: "files-test",
    Key: key,
    ContentType: "image/png",
  });
});

test("takes a queue event to the issue worker", async () => {
  const result = await handler({
    Records: [
      {
        messageId: "m-1",
        body: "{}",
        attributes: { ApproximateReceiveCount: "1" },
      },
    ],
  });

  expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m-1" }] });
});
