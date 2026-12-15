import { InvokeCommand, type LambdaClient } from "@aws-sdk/client-lambda";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { lambdaRenderer, s3Library, s3Links } from "./preview-adapters.ts";

const FUNCTION = "certqr-test-render";
const FILES = "certqr-test-files";
const TEMPLATES = "certqr-test-templates";
const KEY = "workspace/w1/templates/t1/v1-u1.html";

function answering(answer: unknown) {
  const sent: { input: unknown }[] = [];
  const send = (command: { input: unknown }) => {
    sent.push(command);
    return Promise.resolve(answer);
  };
  return { sent, send };
}

const payload = (value: unknown) => ({
  Payload: new TextEncoder().encode(JSON.stringify(value)),
});

describe("lambdaRenderer", () => {
  test("asks the function for a PNG under previews/ and returns its key", async () => {
    const lambda = answering(payload({ key: "previews/p1.png", bytes: 9 }));
    const renderer = lambdaRenderer(
      { send: lambda.send } as unknown as LambdaClient,
      FUNCTION,
    );

    await expect(renderer.render(KEY, { student_name: "Ada" })).resolves.toBe(
      "previews/p1.png",
    );

    expect(lambda.sent[0]).toBeInstanceOf(InvokeCommand);
    const input = lambda.sent[0]!.input as {
      FunctionName: string;
      InvocationType: string;
      Payload: string;
    };
    expect(input.FunctionName).toBe(FUNCTION);
    expect(input.InvocationType).toBe("RequestResponse");
    expect(JSON.parse(input.Payload)).toEqual({
      templateKey: KEY,
      values: { student_name: "Ada" },
      format: "png",
      prefix: "previews",
    });
  });

  // The key the render function really makes: previews/<randomUUID>.png.
  test("accepts the key shape the render function makes", async () => {
    const key = `previews/${randomUUID()}.png`;
    const lambda = answering(payload({ key }));
    const renderer = lambdaRenderer(
      { send: lambda.send } as unknown as LambdaClient,
      FUNCTION,
    );

    await expect(renderer.render(KEY, {})).resolves.toBe(key);
  });

  test("fails when the function reports an error", async () => {
    const lambda = answering({
      FunctionError: "Unhandled",
      ...payload({ errorMessage: "invalid" }),
    });
    const renderer = lambdaRenderer(
      { send: lambda.send } as unknown as LambdaClient,
      FUNCTION,
    );

    await expect(renderer.render(KEY, {})).rejects.toThrow("Unhandled");
  });

  test.each([
    ["no key", { bytes: 1 }],
    ["a key outside previews/", { key: "renders/p1.png" }],
    ["a climbing key", { key: "previews/../x.png" }],
  ])("refuses an answer with %s", async (_, answer) => {
    const lambda = answering(payload(answer));
    const renderer = lambdaRenderer(
      { send: lambda.send } as unknown as LambdaClient,
      FUNCTION,
    );

    await expect(renderer.render(KEY, {})).rejects.toThrow("unexpected");
  });
});

describe("s3Links", () => {
  test("signs a read of the file that lasts five minutes", async () => {
    const s3 = new S3Client({
      region: "ap-southeast-2",
      credentials: { accessKeyId: "AKIAFAKE", secretAccessKey: "fake" },
    });

    const url = new URL(await s3Links(s3, FILES).link("previews/p1.png"));

    expect(url.hostname).toBe(`${FILES}.s3.ap-southeast-2.amazonaws.com`);
    expect(url.pathname).toBe("/previews/p1.png");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  });
});

describe("s3Library", () => {
  test("reads library/<id>.html from the templates bucket", async () => {
    const s3 = answering({
      Body: { transformToString: () => Promise.resolve("<p>Hi</p>") },
    });
    const library = s3Library(
      { send: s3.send } as unknown as S3Client,
      TEMPLATES,
    );

    await expect(library.read("space")).resolves.toBe("<p>Hi</p>");

    expect(s3.sent[0]).toBeInstanceOf(GetObjectCommand);
    expect(s3.sent[0]!.input).toEqual({
      Bucket: TEMPLATES,
      Key: "library/space.html",
    });
  });

  test("fails on an object with no body", async () => {
    const s3 = answering({});

    await expect(
      s3Library({ send: s3.send } as unknown as S3Client, TEMPLATES).read("a"),
    ).rejects.toThrow("no body");
  });
});
