import {
  GetItemCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import {
  key,
  NEW_ITEM_ONLY,
  queryAll,
  text,
} from "../../workspaces/adapters/items.ts";
import type { IssueRepository, JobTask } from "../domain/repository.ts";

const STATES: readonly JobTask["state"][] = ["pending", "done", "failed"];

export function dynamoIssue(
  client: DynamoDBClient,
  table: string,
): IssueRepository {
  return {
    async startJob(workspaceId, classId, { jobId, consentVersion, by, at }) {
      // The first consent stays: a repeat joins the job it started.
      const { Attributes } = await client.send(
        new UpdateItemCommand({
          TableName: table,
          Key: key(`WS#${workspaceId}`, `CLASS#${classId}`),
          UpdateExpression:
            "SET jobId = if_not_exists(jobId, :job), consentVersion = if_not_exists(consentVersion, :version), consentBy = if_not_exists(consentBy, :by), consentAt = if_not_exists(consentAt, :at)",
          ConditionExpression: "#status = :active",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":job": { S: jobId },
            ":version": { S: consentVersion },
            ":by": { S: by },
            ":at": { S: at },
            ":active": { S: "active" },
          },
          ReturnValues: "ALL_NEW",
        }),
      );
      const id = text(Attributes ?? {}, "jobId");
      await client.send(
        new UpdateItemCommand({
          TableName: table,
          Key: key(`JOB#${id}`, "META"),
          UpdateExpression:
            "SET ws = if_not_exists(ws, :ws), classId = if_not_exists(classId, :class), createdAt = if_not_exists(createdAt, :at), queuedAt = :at REMOVE pdfQueuedAt, pdfReadyAt, pdfBytes, pdfCertificates",
          ExpressionAttributeValues: {
            ":ws": { S: workspaceId },
            ":class": { S: classId },
            ":at": { S: at },
          },
        }),
      );
      return id;
    },
    async assign(job, student, certificateId) {
      const put = (
        pk: string,
        sk: string,
        item: Record<string, { S: string }>,
      ) => ({
        Put: {
          TableName: table,
          ConditionExpression: NEW_ITEM_ONLY,
          Item: { ...key(pk, sk), ...item },
        },
      });
      const fields = {
        givenName: { S: student.givenName },
        familyName: { S: student.familyName },
        scratchUrl: { S: student.scratchUrl },
        projectTitle: { S: student.projectTitle },
        status: { S: "pending" },
        confirmedBy: { S: student.confirmation?.by ?? "" },
        confirmedAt: { S: student.confirmation?.at ?? "" },
        jobId: { S: job.id },
        consentVersion: { S: job.consent.version },
        consentBy: { S: job.consent.by },
        consentAt: { S: job.consent.at },
      };
      try {
        await client.send(
          new TransactWriteItemsCommand({
            TransactItems: [
              {
                // Only the row that was checked, and only once.
                Delete: {
                  TableName: table,
                  Key: key(`CLASS#${job.classId}`, `CERT#${student.id}`),
                  ConditionExpression:
                    "#status = :pending AND givenName = :given AND familyName = :family AND scratchUrl = :url AND (projectTitle = :title OR attribute_not_exists(projectTitle)) AND attribute_exists(confirmedBy) AND attribute_not_exists(jobId)",
                  ExpressionAttributeNames: { "#status": "status" },
                  ExpressionAttributeValues: {
                    ":pending": fields.status,
                    ":given": fields.givenName,
                    ":family": fields.familyName,
                    ":url": fields.scratchUrl,
                    ":title": fields.projectTitle,
                  },
                },
              },
              put(`CLASS#${job.classId}`, `CERT#${certificateId}`, fields),
              put(`CERT#${certificateId}`, "META", {
                ws: { S: job.workspaceId },
                classId: { S: job.classId },
              }),
              put(`JOB#${job.id}`, `CERT#${certificateId}`, {
                state: { S: "pending" },
              }),
            ],
          }),
        );
      } catch (error) {
        const moved =
          error instanceof TransactionCanceledException &&
          error.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed";
        if (!moved) throw error;
      }
    },
    async job(jobId) {
      const { Item } = await client.send(
        new GetItemCommand({
          TableName: table,
          Key: key(`JOB#${jobId}`, "META"),
        }),
      );
      if (!Item) return undefined;
      const pdfQueuedAt = Item["pdfQueuedAt"]?.S;
      const pdfReadyAt = Item["pdfReadyAt"]?.S;
      const pdfBytes = Item["pdfBytes"]?.N;
      return {
        workspaceId: text(Item, "ws"),
        classId: text(Item, "classId"),
        queuedAt: text(Item, "queuedAt"),
        ...(pdfQueuedAt && { pdfQueuedAt }),
        ...(pdfReadyAt && { pdfReadyAt }),
        ...(pdfBytes && { pdfBytes: Number(pdfBytes) }),
      };
    },
    async claimPdf(jobId, certificateIds, at) {
      try {
        await client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: key(`JOB#${jobId}`, "META"),
            UpdateExpression: "SET pdfQueuedAt = :at, pdfCertificates = :ids",
            ConditionExpression:
              "attribute_exists(PK) AND attribute_not_exists(pdfQueuedAt)",
            ExpressionAttributeValues: {
              ":at": { S: at },
              ":ids": { L: certificateIds.map((id) => ({ S: id })) },
            },
          }),
        );
        return true;
      } catch (error) {
        if ((error as Error).name === "ConditionalCheckFailedException") {
          return false;
        }
        throw error;
      }
    },
    async releasePdf(jobId) {
      await client.send(
        new UpdateItemCommand({
          TableName: table,
          Key: key(`JOB#${jobId}`, "META"),
          UpdateExpression: "REMOVE pdfQueuedAt, pdfCertificates",
        }),
      );
    },
    async tasks(jobId) {
      const items = await queryAll(client, {
        TableName: table,
        ConsistentRead: true,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `JOB#${jobId}` },
          ":sk": { S: "CERT#" },
        },
      });
      return items.map((item) => {
        const state = STATES.find((known) => known === text(item, "state"));
        if (!state) throw new Error("task has an unknown state");
        const bytes = item["bytes"]?.N;
        return {
          certificateId: text(item, "SK").slice("CERT#".length),
          state,
          ...(bytes && { bytes: Number(bytes) }),
        };
      });
    },
  };
}
