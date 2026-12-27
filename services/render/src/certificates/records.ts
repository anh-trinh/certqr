// The items the worker reads and writes: docs/data-model.md.
import {
  GetItemCommand,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type AttributeValue,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import type { CertificateRecords } from "./worker.ts";

type Item = Record<string, AttributeValue>;

const VERSION_DIGITS = 6;

const key = (pk: string, sk: string): Item => ({
  PK: { S: pk },
  SK: { S: sk },
});

function text(item: Item, name: string): string {
  const value = item[name]?.S;
  if (value === undefined) throw new Error(`item has no ${name}`);
  return value;
}

// A redelivery, or a class on its way out, leaves nothing to render.
function isOpen(task: Item, certificate: Item, record: Item): boolean {
  return (
    text(task, "state") !== "done" &&
    text(certificate, "status") === "pending" &&
    text(record, "status") === "active"
  );
}

export function dynamoRecords(
  client: DynamoDBClient,
  table: string,
): CertificateRecords {
  const get = async (pk: string, sk: string) => {
    const { Item } = await client.send(
      new GetItemCommand({
        TableName: table,
        Key: key(pk, sk),
        ConsistentRead: true,
      }),
    );
    return Item;
  };

  return {
    async load(jobId, certificateId) {
      const job = await get(`JOB#${jobId}`, "META");
      if (!job) return undefined;
      const ws = text(job, "ws");
      const classId = text(job, "classId");
      const [task, certificate, record] = await Promise.all([
        get(`JOB#${jobId}`, `CERT#${certificateId}`),
        get(`CLASS#${classId}`, `CERT#${certificateId}`),
        get(`WS#${ws}`, `CLASS#${classId}`),
      ]);
      if (
        !task ||
        !certificate ||
        !record ||
        !isOpen(task, certificate, record)
      ) {
        return undefined;
      }
      const version = String(record["templateVersion"]?.N).padStart(
        VERSION_DIGITS,
        "0",
      );
      const [workspace, template] = await Promise.all([
        get(`WS#${ws}`, "META"),
        get(`WS#${ws}`, `TPL#${text(record, "templateId")}#V#${version}`),
      ]);
      if (!workspace || !template) {
        throw new Error("workspace or template version is missing");
      }
      return {
        classId,
        templateKey: text(template, "s3Key"),
        hash: text(template, "hash"),
        givenName: text(certificate, "givenName"),
        familyName: text(certificate, "familyName"),
        projectTitle: text(certificate, "projectTitle"),
        className: text(record, "name"),
        teacherName: text(record, "teacherName"),
        issueDate: text(record, "issueDate"),
        orgName: text(workspace, "name"),
      };
    },

    // Together, so a retry never sees an issued certificate on an open task.
    // shortcut: a class deleted mid-render leaves certs/<id>.png behind; the
    // erasure card must sweep that prefix after the job drains.
    async issued(jobId, classId, certificateId, at) {
      await client.send(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Update: {
                TableName: table,
                Key: key(`CLASS#${classId}`, `CERT#${certificateId}`),
                UpdateExpression: "SET #status = :issued, issuedAt = :at",
                ConditionExpression: "#status = :pending",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":issued": { S: "issued" },
                  ":pending": { S: "pending" },
                  ":at": { S: at },
                },
              },
            },
            {
              Update: {
                TableName: table,
                Key: key(`JOB#${jobId}`, `CERT#${certificateId}`),
                UpdateExpression:
                  "SET #state = :done, finishedAt = :at REMOVE errorCode",
                ExpressionAttributeNames: { "#state": "state" },
                ExpressionAttributeValues: {
                  ":done": { S: "done" },
                  ":at": { S: at },
                },
              },
            },
          ],
        }),
      );
    },

    async failed(jobId, certificateId, errorCode, at) {
      try {
        await client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: key(`JOB#${jobId}`, `CERT#${certificateId}`),
            UpdateExpression:
              "SET #state = :failed, errorCode = :code, finishedAt = :at",
            ConditionExpression: "attribute_exists(PK) AND #state <> :done",
            ExpressionAttributeNames: { "#state": "state" },
            ExpressionAttributeValues: {
              ":failed": { S: "failed" },
              ":done": { S: "done" },
              ":code": { S: errorCode },
              ":at": { S: at },
            },
          }),
        );
      } catch (error) {
        if ((error as Error).name !== "ConditionalCheckFailedException") {
          throw error;
        }
      }
    },
  };
}
