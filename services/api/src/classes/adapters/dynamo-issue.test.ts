import {
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { describe, expect, test } from "vitest";
import type { Student } from "../domain/student.ts";
import { dynamoIssue } from "./dynamo-issue.ts";

const TABLE = "certqr-test-main";
const JOB = { jobId: "j1", consentVersion: "v1", by: "sub-kim", at: "t1" };
const STUDENT: Student = {
  id: "s1",
  givenName: "Mai",
  familyName: "Tran",
  scratchUrl: "u",
  projectTitle: "Cat Game",
  status: "pending",
  confirmation: { by: "sub-kim", at: "t0" },
};

function setup(...answers: unknown[]) {
  const sent: { constructor: unknown; input: unknown }[] = [];
  const client = {
    send: (command: { input: unknown }) => {
      sent.push(command);
      const answer = answers.shift() ?? {};
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    },
  } as unknown as DynamoDBClient;
  return { issues: dynamoIssue(client, TABLE), sent };
}

const cancelled = (...codes: string[]) =>
  new TransactionCanceledException({
    message: "x",
    $metadata: {},
    CancellationReasons: codes.map((code) => ({ Code: code })),
  });

describe("startJob", () => {
  test("keeps the job the class already has", async () => {
    const { issues, sent } = setup({ Attributes: { jobId: { S: "first" } } });

    const id = await issues.startJob("w1", "c1", JOB);

    expect(id).toBe("first");
    expect(sent[0]).toBeInstanceOf(UpdateItemCommand);
    expect(sent[0]?.input).toMatchObject({
      Key: { PK: { S: "WS#w1" }, SK: { S: "CLASS#c1" } },
      UpdateExpression: expect.stringContaining(
        "jobId = if_not_exists(jobId, :job)",
      ) as string,
      ConditionExpression: "#status = :active",
    });
    // Every issue restarts the clock the status reads; the rest stays.
    expect(sent[1]?.input).toMatchObject({
      Key: { PK: { S: "JOB#first" }, SK: { S: "META" } },
      UpdateExpression:
        "SET ws = if_not_exists(ws, :ws), classId = if_not_exists(classId, :class), createdAt = if_not_exists(createdAt, :at), queuedAt = :at REMOVE pdfQueuedAt, pdfReadyAt, pdfBytes, pdfCertificates",
      ExpressionAttributeValues: {
        ":ws": { S: "w1" },
        ":class": { S: "c1" },
        ":at": { S: "t1" },
      },
    });
  });
});

describe("assign", () => {
  const job = {
    id: "j1",
    workspaceId: "w1",
    classId: "c1",
    consent: { version: "v2", by: "sub-lee", at: "t2" },
  };

  test("moves the student to the certificate ID in one transaction", async () => {
    const { issues, sent } = setup();

    await issues.assign(job, STUDENT, "CERTID");

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(TransactWriteItemsCommand);
    expect(sent[0]?.input).toMatchObject({
      TransactItems: [
        {
          Delete: {
            Key: { PK: { S: "CLASS#c1" }, SK: { S: "CERT#s1" } },
            ConditionExpression: expect.stringContaining(
              "#status = :pending",
            ) as string,
          },
        },
        {
          Put: {
            Item: {
              PK: { S: "CLASS#c1" },
              SK: { S: "CERT#CERTID" },
              jobId: { S: "j1" },
              givenName: { S: "Mai" },
              confirmedBy: { S: "sub-kim" },
              consentVersion: { S: "v2" },
              consentBy: { S: "sub-lee" },
              consentAt: { S: "t2" },
              status: { S: "pending" },
            },
          },
        },
        {
          Put: {
            Item: {
              PK: { S: "CERT#CERTID" },
              SK: { S: "META" },
              ws: { S: "w1" },
              classId: { S: "c1" },
            },
          },
        },
        {
          Put: {
            Item: {
              PK: { S: "JOB#j1" },
              SK: { S: "CERT#CERTID" },
              state: { S: "pending" },
            },
          },
        },
      ],
    });
  });

  test("leaves a student that changed or moved since it was read", async () => {
    const { issues } = setup(
      cancelled("ConditionalCheckFailed", "None", "None", "None"),
    );

    await expect(issues.assign(job, STUDENT, "CERTID")).resolves.toBe(
      undefined,
    );
  });

  test("passes on any other cancellation", async () => {
    const { issues } = setup(cancelled("None", "ThrottlingError"));

    await expect(issues.assign(job, STUDENT, "CERTID")).rejects.toThrow("x");
  });
});

describe("tasks", () => {
  test("reads the certificate tasks of a job", async () => {
    const { issues, sent } = setup({
      Items: [{ SK: { S: "CERT#a" }, state: { S: "done" } }],
    });

    expect(await issues.tasks("j1")).toEqual([
      { certificateId: "a", state: "done" },
    ]);
    expect(sent[0]).toBeInstanceOf(QueryCommand);
    expect(sent[0]?.input).toMatchObject({
      ConsistentRead: true,
      ExpressionAttributeValues: {
        ":pk": { S: "JOB#j1" },
        ":sk": { S: "CERT#" },
      },
    });
  });
});

describe("job", () => {
  test("reads the workspace and queue time of a job", async () => {
    const { issues, sent } = setup({
      Item: {
        ws: { S: "w1" },
        classId: { S: "c1" },
        queuedAt: { S: "t1" },
      },
    });

    expect(await issues.job("j1")).toEqual({
      workspaceId: "w1",
      classId: "c1",
      queuedAt: "t1",
    });
    expect(sent[0]?.input).toMatchObject({
      Key: { PK: { S: "JOB#j1" }, SK: { S: "META" } },
    });
  });

  test("is undefined for a job that does not exist", async () => {
    const { issues } = setup({});

    expect(await issues.job("j1")).toBeUndefined();
  });
});

describe("claiming the class PDF", () => {
  test("writes the order once", async () => {
    const { issues, sent } = setup();

    expect(await issues.claimPdf("j1", ["B", "A"], "t1")).toBe(true);
    expect(sent[0]?.input).toMatchObject({
      Key: { PK: { S: "JOB#j1" }, SK: { S: "META" } },
      ConditionExpression:
        "attribute_exists(PK) AND attribute_not_exists(pdfQueuedAt)",
      ExpressionAttributeValues: {
        ":at": { S: "t1" },
        ":ids": { L: [{ S: "B" }, { S: "A" }] },
      },
    });
  });

  test("says no when another request holds it", async () => {
    const error = new Error("held");
    error.name = "ConditionalCheckFailedException";
    const { issues } = setup(error);

    expect(await issues.claimPdf("j1", ["A"], "t1")).toBe(false);
  });

  test("can be released", async () => {
    const { issues, sent } = setup();

    await issues.releasePdf("j1");

    expect(sent[0]?.input).toMatchObject({
      UpdateExpression: "REMOVE pdfQueuedAt, pdfCertificates",
    });
  });
});

test("reads the size of a finished task", async () => {
  const { issues } = setup({
    Items: [
      { SK: { S: "CERT#a" }, state: { S: "done" }, bytes: { N: "2048" } },
    ],
  });

  expect(await issues.tasks("j1")).toEqual([
    { certificateId: "a", state: "done", bytes: 2048 },
  ]);
});
