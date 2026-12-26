import {
  ConditionalCheckFailedException,
  GetItemCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { DomainError } from "../../shared/domain/errors.ts";
import {
  key,
  NEW_ITEM_ONLY,
  queryAll,
  text,
  type Item,
} from "../../workspaces/adapters/items.ts";
import type { ClassRecord } from "../domain/class.ts";
import type { ClassRepository } from "../domain/repository.ts";
import type { Student, StudentStatus } from "../domain/student.ts";

const STATUSES: readonly StudentStatus[] = [
  "pending",
  "issued",
  "revoked",
  "removed",
];

function toClass(item: Item, workspaceId: string): ClassRecord {
  return {
    id: text(item, "SK").slice("CLASS#".length),
    workspaceId,
    name: text(item, "name"),
    teacherName: text(item, "teacherName"),
    issueDate: text(item, "issueDate"),
    templateId: text(item, "templateId"),
    templateVersion: Number(item["templateVersion"]?.N),
    createdAt: text(item, "createdAt"),
  };
}

function toStudent(item: Item): Student {
  const stored = text(item, "status");
  const status = STATUSES.find((known) => known === stored);
  if (!status) throw new Error("item has an unknown status");
  return {
    id: text(item, "SK").slice("CERT#".length),
    givenName: text(item, "givenName"),
    familyName: text(item, "familyName"),
    scratchUrl: text(item, "scratchUrl"),
    // Students saved before titles were kept have none.
    projectTitle: item["projectTitle"]?.S ?? "",
    status,
  };
}

// Only a pending student can change: an issued one is already printed.
const IS_PENDING = "attribute_exists(PK) AND #status = :pending";

export function dynamoClasses(
  client: DynamoDBClient,
  table: string,
): ClassRepository {
  const studentKey = (classId: string, studentId: string) =>
    key(`CLASS#${classId}`, `CERT#${studentId}`);

  // Says why a conditional update failed: nothing there, or no longer pending.
  async function refuse(classId: string, studentId: string): Promise<never> {
    const { Item } = await client.send(
      new GetItemCommand({
        TableName: table,
        Key: studentKey(classId, studentId),
        ConsistentRead: true,
      }),
    );
    const gone = !Item || Item["status"]?.S === "removed";
    throw new DomainError(gone ? "not-found" : "conflict");
  }

  async function updatePending(
    classId: string,
    studentId: string,
    expression: string,
    values: Record<string, { S: string }>,
  ): Promise<void> {
    try {
      await client.send(
        new UpdateItemCommand({
          TableName: table,
          Key: studentKey(classId, studentId),
          UpdateExpression: expression,
          ConditionExpression: IS_PENDING,
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":pending": { S: "pending" },
            ...values,
          },
        }),
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return refuse(classId, studentId);
      }
      throw error;
    }
  }

  return {
    async create(record) {
      await client.send(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Put: {
                TableName: table,
                ConditionExpression: NEW_ITEM_ONLY,
                Item: {
                  ...key(`WS#${record.workspaceId}`, `CLASS#${record.id}`),
                  name: { S: record.name },
                  teacherName: { S: record.teacherName },
                  issueDate: { S: record.issueDate },
                  templateId: { S: record.templateId },
                  templateVersion: { N: String(record.templateVersion) },
                  status: { S: "active" },
                  createdAt: { S: record.createdAt },
                },
              },
            },
          ],
        }),
      );
    },
    async find(workspaceId, classId) {
      const { Item } = await client.send(
        new GetItemCommand({
          TableName: table,
          Key: key(`WS#${workspaceId}`, `CLASS#${classId}`),
          ConsistentRead: true,
        }),
      );
      return Item && Item["status"]?.S === "active"
        ? toClass(Item, workspaceId)
        : undefined;
    },
    async list(workspaceId) {
      const items = await queryAll(client, {
        TableName: table,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `WS#${workspaceId}` },
          ":sk": { S: "CLASS#" },
        },
      });
      return items
        .filter((item) => item["status"]?.S === "active")
        .map((item) => toClass(item, workspaceId));
    },
    async listStudents(classId) {
      const items = await queryAll(client, {
        TableName: table,
        ConsistentRead: true,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `CLASS#${classId}` },
          ":sk": { S: "CERT#" },
        },
      });
      // Filter first: a removed student has no name left to read.
      return items
        .filter((item) => item["status"]?.S !== "removed")
        .map(toStudent);
    },
    async addStudents(classId, students) {
      try {
        await client.send(
          new TransactWriteItemsCommand({
            TransactItems: students.map((student) => ({
              Put: {
                TableName: table,
                ConditionExpression: NEW_ITEM_ONLY,
                Item: {
                  ...studentKey(classId, student.id),
                  givenName: { S: student.givenName },
                  familyName: { S: student.familyName },
                  scratchUrl: { S: student.scratchUrl },
                  projectTitle: { S: student.projectTitle },
                  status: { S: student.status },
                },
              },
            })),
          }),
        );
      } catch (error) {
        // Throttling and busy items cancel a transaction too; only a student
        // that exists already is a conflict, the rest is a failure to log.
        const repeated =
          error instanceof TransactionCanceledException &&
          error.CancellationReasons?.some(
            (reason) => reason.Code === "ConditionalCheckFailed",
          );
        throw repeated ? new DomainError("conflict") : error;
      }
    },
    updateStudent: (classId, studentId, row) =>
      updatePending(
        classId,
        studentId,
        "SET givenName = :given, familyName = :family, scratchUrl = :url, projectTitle = :title",
        {
          ":given": { S: row.givenName },
          ":family": { S: row.familyName },
          ":url": { S: row.scratchUrl },
          ":title": { S: row.projectTitle },
        },
      ),
    removeStudent: (classId, studentId) =>
      updatePending(
        classId,
        studentId,
        "SET #status = :removed REMOVE givenName, familyName, scratchUrl, projectTitle",
        { ":removed": { S: "removed" } },
      ),
  };
}
