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
    ...(item["jobId"] && { jobId: text(item, "jobId") }),
    ...(item["confirmedBy"] && {
      confirmation: {
        by: text(item, "confirmedBy"),
        at: text(item, "confirmedAt"),
      },
    }),
  };
}

// Only a pending student outside a job can change: the rest are printed or
// about to be.
const IS_PENDING =
  "attribute_exists(PK) AND #status = :pending AND attribute_not_exists(jobId)";
// Rows saved before titles were kept have none, which reads as "".
const isUnchanged = (title: string) =>
  `${IS_PENDING} AND scratchUrl = :url AND ${title ? "projectTitle = :title" : "(attribute_not_exists(projectTitle) OR projectTitle = :title)"}`;
const SET_FIELDS =
  "SET givenName = :given, familyName = :family, scratchUrl = :url, projectTitle = :title";
const CONFIRMATION = "confirmedBy, confirmedAt";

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

  // False when the condition does not hold.
  async function tryUpdate(
    classId: string,
    studentId: string,
    expression: string,
    condition: string,
    values: Record<string, { S: string }>,
  ): Promise<boolean> {
    try {
      await client.send(
        new UpdateItemCommand({
          TableName: table,
          Key: studentKey(classId, studentId),
          UpdateExpression: expression,
          ConditionExpression: condition,
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":pending": { S: "pending" },
            ...values,
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async function updatePending(
    classId: string,
    studentId: string,
    expression: string,
    values: Record<string, { S: string }>,
    condition = IS_PENDING,
  ): Promise<void> {
    const args = [classId, studentId, expression, condition, values] as const;
    if (!(await tryUpdate(...args))) await refuse(classId, studentId);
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
    async updateStudent(classId, studentId, row) {
      const values = {
        ":given": { S: row.givenName },
        ":family": { S: row.familyName },
        ":url": { S: row.scratchUrl },
        ":title": { S: row.projectTitle },
      };
      // Keep the confirmation only over the same link and title. If another
      // save gets in between, the worst case is one confirmation too few.
      const kept = await tryUpdate(
        classId,
        studentId,
        SET_FIELDS,
        isUnchanged(row.projectTitle),
        values,
      );
      if (kept) return;
      await updatePending(
        classId,
        studentId,
        `${SET_FIELDS} REMOVE ${CONFIRMATION}`,
        values,
      );
    },
    confirmStudent: (classId, studentId, seen, { by, at }) =>
      updatePending(
        classId,
        studentId,
        "SET confirmedBy = :by, confirmedAt = :at",
        {
          ":url": { S: seen.scratchUrl },
          ":title": { S: seen.projectTitle },
          ":by": { S: by },
          ":at": { S: at },
        },
        isUnchanged(seen.projectTitle),
      ),
    unconfirmStudent: (classId, studentId) =>
      updatePending(classId, studentId, `REMOVE ${CONFIRMATION}`, {}),
    removeStudent: (classId, studentId) =>
      updatePending(
        classId,
        studentId,
        `SET #status = :removed REMOVE givenName, familyName, scratchUrl, projectTitle, ${CONFIRMATION}`,
        { ":removed": { S: "removed" } },
      ),
  };
}
