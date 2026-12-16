import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { DomainError } from "../../shared/domain/errors.ts";
import {
  key,
  NEW_ITEM_ONLY,
  queryAll,
  text,
  type Item,
} from "../../workspaces/adapters/items.ts";
import type { TemplateRepository } from "../domain/repository.ts";
import { hashOf, verified, type TemplateVersion } from "../domain/template.ts";

const SAVE_ATTEMPTS = 3;
// Zero padded so that versions sort as numbers.
const VERSION_DIGITS = 6;

const itemKey = (workspaceId: string, templateId: string, version: number) =>
  key(
    `WS#${workspaceId}`,
    `TPL#${templateId}#V#${String(version).padStart(VERSION_DIGITS, "0")}`,
  );

function toVersion(item: Item): TemplateVersion {
  const [, templateId = "", , version] = text(item, "SK").split("#");
  return {
    workspaceId: text(item, "PK").slice("WS#".length),
    templateId,
    version: Number(version),
    name: text(item, "name"),
    hash: text(item, "hash"),
    createdAt: text(item, "createdAt"),
  };
}

export function dynamoS3Templates(
  dynamo: DynamoDBClient,
  table: string,
  s3: S3Client,
  bucket: string,
  newId: () => string,
): TemplateRepository {
  return {
    async save(draft, html, from) {
      const { workspaceId, templateId, name, createdAt } = draft;
      const hash = hashOf(html);
      // The item write claims the number: a taken one means a racing save.
      for (let version = from; version < from + SAVE_ATTEMPTS; version += 1) {
        // A name of its own, so an object a failed save left blocks nothing.
        const s3Key = `workspace/${workspaceId}/templates/${templateId}/v${String(version)}-${newId()}.html`;
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: s3Key,
            Body: html,
            ContentType: "text/html; charset=utf-8",
            // The bucket policy refuses a write without it.
            IfNoneMatch: "*",
          }),
        );
        try {
          await dynamo.send(
            new PutItemCommand({
              TableName: table,
              Item: {
                ...itemKey(workspaceId, templateId, version),
                s3Key: { S: s3Key },
                hash: { S: hash },
                name: { S: name },
                createdAt: { S: createdAt },
              },
              ConditionExpression: NEW_ITEM_ONLY,
            }),
          );
        } catch (error) {
          if (error instanceof ConditionalCheckFailedException) continue;
          throw error;
        }
        return { ...draft, version, hash };
      }
      throw new DomainError("conflict");
    },
    async list(workspaceId, templateId) {
      const items = await queryAll(dynamo, {
        TableName: table,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `WS#${workspaceId}` },
          ":sk": { S: templateId ? `TPL#${templateId}#V#` : "TPL#" },
        },
        // The next version number is counted from this.
        ConsistentRead: true,
      });
      return items.map(toVersion);
    },
    async find(workspaceId, templateId, version) {
      const { Item } = await dynamo.send(
        new GetItemCommand({
          TableName: table,
          Key: itemKey(workspaceId, templateId, version),
          ConsistentRead: true,
        }),
      );
      if (!Item) return undefined;
      const found = toVersion(Item);
      const s3Key = text(Item, "s3Key");
      const { Body } = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: s3Key }),
      );
      if (!Body) throw new Error("template object has no body");
      const html = verified(await Body.transformToString(), found.hash);
      return { ...found, html, s3Key };
    },
  };
}
