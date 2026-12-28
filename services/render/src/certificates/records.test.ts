import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { expect, test } from "vitest";
import { dynamoRecords } from "./records.ts";

type Attributes = Record<
  string,
  { S?: string; N?: string; L?: { S: string }[] }
>;

const s = (value: string) => ({ S: value });

function items(overrides: Record<string, Attributes | undefined> = {}) {
  return {
    "JOB#job-1|META": { ws: s("ws-1"), classId: s("class-1") },
    "JOB#job-1|CERT#ID": { state: s("pending") },
    "CLASS#class-1|CERT#ID": {
      status: s("pending"),
      givenName: s("Ada"),
      familyName: s("Example"),
      projectTitle: s("Space Maze"),
    },
    "WS#ws-1|CLASS#class-1": {
      name: s("Scratch Club"),
      teacherName: s("Alex Rivers"),
      issueDate: s("2026-12-16"),
      templateId: s("tpl-1"),
      templateVersion: { N: "2" },
      status: s("active"),
    },
    "WS#ws-1|META": { name: s("Sample Coding Club") },
    "WS#ws-1|TPL#tpl-1#V#000002": {
      s3Key: s("workspace/ws-1/templates/tpl-1/v2-x.html"),
      hash: s("abc"),
    },
    ...overrides,
  } as Record<string, Attributes | undefined>;
}

function setup(stored = items(), writeError?: Error) {
  const sent: { name: string; input: Record<string, unknown> }[] = [];
  const client = new DynamoDBClient({ region: "ap-southeast-2" });
  client.send = (async (command: {
    constructor: { name: string };
    input: { Key?: Record<string, { S: string }> };
  }) => {
    const { name } = command.constructor;
    sent.push({ name, input: command.input as Record<string, unknown> });
    if (name === "GetItemCommand") {
      const { PK, SK } = command.input.Key!;
      return { Item: stored[`${PK!.S}|${SK!.S}`] };
    }
    if (writeError) throw writeError;
    return {};
  }) as typeof client.send;
  return { records: dynamoRecords(client, "table-test"), sent };
}

test("collects what a certificate is rendered from", async () => {
  const { records } = setup();

  expect(await records.load("job-1", "ID")).toEqual({
    classId: "class-1",
    templateKey: "workspace/ws-1/templates/tpl-1/v2-x.html",
    hash: "abc",
    givenName: "Ada",
    familyName: "Example",
    projectTitle: "Space Maze",
    className: "Scratch Club",
    teacherName: "Alex Rivers",
    issueDate: "2026-12-16",
    orgName: "Sample Coding Club",
  });
});

test.each([
  ["the job is gone", { "JOB#job-1|META": undefined }],
  ["the task is done", { "JOB#job-1|CERT#ID": { state: s("done") } }],
  ["the job has no such task", { "JOB#job-1|CERT#ID": undefined }],
  [
    "the certificate is issued",
    { "CLASS#class-1|CERT#ID": { status: s("issued") } },
  ],
  [
    "the class is being deleted",
    { "WS#ws-1|CLASS#class-1": { status: s("deleting") } },
  ],
])("has nothing to render when %s", async (_, overrides) => {
  const { records } = setup(items(overrides));

  expect(await records.load("job-1", "ID")).toBeUndefined();
});

test("fails when the template version is missing", async () => {
  const { records } = setup(items({ "WS#ws-1|TPL#tpl-1#V#000002": undefined }));

  await expect(records.load("job-1", "ID")).rejects.toThrow("template");
});

test("issues the certificate and finishes the task together", async () => {
  const { records, sent } = setup();

  await records.issued(
    "job-1",
    "class-1",
    "ID",
    "2026-12-27T01:00:00.000Z",
    2048,
  );

  expect(sent.map((c) => c.name)).toEqual(["TransactWriteItemsCommand"]);
  expect(sent[0]!.input).toMatchObject({
    TransactItems: [
      {
        Update: {
          Key: { PK: s("CLASS#class-1"), SK: s("CERT#ID") },
          ConditionExpression: "#status = :pending",
        },
      },
      {
        Update: {
          Key: { PK: s("JOB#job-1"), SK: s("CERT#ID") },
          ExpressionAttributeValues: { ":bytes": { N: "2048" } },
        },
      },
    ],
  });
});

test("records a failure by its code, never over a finished task", async () => {
  const { records, sent } = setup();

  await records.failed("job-1", "ID", "TimeoutError", "2026-12-27T01:00:00Z");

  expect(sent[0]!.input).toMatchObject({
    ConditionExpression: "attribute_exists(PK) AND #state <> :done",
    ExpressionAttributeValues: {
      ":failed": s("failed"),
      ":code": s("TimeoutError"),
    },
  });
});

test("ignores a failure for a task that is already done", async () => {
  const error = new Error("done");
  error.name = "ConditionalCheckFailedException";
  const { records } = setup(items(), error);

  await expect(
    records.failed("job-1", "ID", "TimeoutError", "2026-12-27T01:00:00Z"),
  ).resolves.toBeUndefined();
});

const claimed = {
  ws: s("ws-1"),
  classId: s("class-1"),
  pdfQueuedAt: s("t0"),
  pdfCertificates: { L: [s("B"), s("A")] },
} as Attributes;

test("lists the certificates of a claimed class PDF", async () => {
  const { records } = setup(items({ "JOB#job-1|META": claimed }));

  expect(await records.classPdf("job-1")).toEqual(["B", "A"]);
});

test.each([
  ["the job is gone", { "JOB#job-1|META": undefined }],
  ["nothing is claimed", {}],
  [
    "it is stored already",
    { "JOB#job-1|META": { ...claimed, pdfReadyAt: s("t1") } },
  ],
  [
    "the class is being deleted",
    {
      "JOB#job-1|META": claimed,
      "WS#ws-1|CLASS#class-1": { status: s("deleting") },
    },
  ],
])("builds no class PDF when %s", async (_, overrides) => {
  const { records } = setup(items(overrides));

  expect(await records.classPdf("job-1")).toBeUndefined();
});

test("marks the class PDF ready only while it is still claimed", async () => {
  const { records, sent } = setup();

  await records.classPdfStored("job-1", "t1", 9000);

  expect(sent[0]?.input).toMatchObject({
    Key: { PK: { S: "JOB#job-1" }, SK: { S: "META" } },
    ConditionExpression: "attribute_exists(pdfQueuedAt)",
    ExpressionAttributeValues: { ":at": { S: "t1" }, ":bytes": { N: "9000" } },
  });
});
