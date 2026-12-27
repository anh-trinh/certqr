import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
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
      try {
        await client.send(
          new PutItemCommand({
            TableName: table,
            ConditionExpression: NEW_ITEM_ONLY,
            Item: {
              ...key(`JOB#${id}`, "META"),
              ws: { S: workspaceId },
              classId: { S: classId },
              createdAt: { S: at },
            },
          }),
        );
      } catch (error) {
        if (!(error instanceof ConditionalCheckFailedException)) throw error;
      }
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
    async jobWorkspace(jobId) {
      const { Item } = await client.send(
        new GetItemCommand({
          TableName: table,
          Key: key(`JOB#${jobId}`, "META"),
        }),
      );
      return Item && text(Item, "ws");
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
        return { certificateId: text(item, "SK").slice("CERT#".length), state };
      });
    },
  };
}
