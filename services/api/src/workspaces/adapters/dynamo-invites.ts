import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { DomainError } from "../../shared/domain/errors.ts";
import { INVITE_ROLES, type StoredInvite } from "../domain/invite.ts";
import type { InviteRepository } from "../domain/repository.ts";
import {
  key,
  membershipItem,
  NEW_ITEM_ONLY,
  queryAll,
  text,
  type Item,
} from "./items.ts";

// A pending invite is one that is still in GSI1, so closing it removes both keys.
const CLOSE = "REMOVE GSI1PK, GSI1SK";

const inviteKey = (id: string) => key(`INVITE#${id}`, "META");

function toInvite(item: Item): StoredInvite {
  const stored = text(item, "role");
  const role = INVITE_ROLES.find((known) => known === stored);
  if (!role) throw new Error("item has an unknown role");
  const expiresAt = Number(item["expiresAt"]?.N);
  if (!Number.isInteger(expiresAt)) throw new Error("item has no expiresAt");
  return {
    id: text(item, "PK").slice("INVITE#".length),
    workspaceId: text(item, "workspaceId"),
    email: text(item, "email"),
    role,
    expiresAt,
    pending: item["GSI1PK"] !== undefined,
  };
}

// A failed condition, or another write to the same invite at the same moment.
function lost(error: unknown): boolean {
  return (
    error instanceof ConditionalCheckFailedException ||
    (error instanceof TransactionCanceledException &&
      (error.CancellationReasons ?? []).some(
        (reason) =>
          reason.Code === "ConditionalCheckFailed" ||
          reason.Code === "TransactionConflict",
      ))
  );
}

async function orNotFound(write: Promise<unknown>): Promise<void> {
  try {
    await write;
  } catch (error) {
    if (lost(error)) throw new DomainError("not-found");
    throw error;
  }
}

export function dynamoInvites(
  client: DynamoDBClient,
  table: string,
): InviteRepository {
  return {
    async create({ id, workspaceId, email, role, expiresAt }) {
      await client.send(
        new PutItemCommand({
          TableName: table,
          Item: {
            ...inviteKey(id),
            GSI1PK: { S: `WS#${workspaceId}` },
            GSI1SK: { S: `INVITE#${expiresAt}#${id}` },
            workspaceId: { S: workspaceId },
            email: { S: email },
            role: { S: role },
            expiresAt: { N: String(expiresAt) },
          },
          ConditionExpression: NEW_ITEM_ONLY,
        }),
      );
    },
    async find(id) {
      const { Item } = await client.send(
        new GetItemCommand({
          TableName: table,
          Key: inviteKey(id),
          // A revoked invite must stop working at once.
          ConsistentRead: true,
        }),
      );
      return Item && toInvite(Item);
    },
    async listPending(workspaceId, nowSeconds) {
      const items = await queryAll(client, {
        TableName: table,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to",
        ExpressionAttributeValues: {
          ":pk": { S: `WS#${workspaceId}` },
          // TTL deletes late, so the range leaves expired invites out.
          ":from": { S: `INVITE#${nowSeconds + 1}` },
          // "$" sorts just after "#", so this ends the INVITE# keys.
          ":to": { S: "INVITE$" },
        },
      });
      return items.map(toInvite);
    },
    revoke: (workspaceId, id, at) =>
      orNotFound(
        client.send(
          new UpdateItemCommand({
            TableName: table,
            Key: inviteKey(id),
            UpdateExpression: `SET revokedAt = :at ${CLOSE}`,
            ConditionExpression:
              "workspaceId = :ws AND attribute_exists(GSI1PK)",
            ExpressionAttributeValues: {
              ":at": { S: at.toISOString() },
              ":ws": { S: workspaceId },
            },
          }),
        ),
      ),
    accept: (invite, member, at) =>
      orNotFound(
        client.send(
          new TransactWriteItemsCommand({
            TransactItems: [
              {
                Update: {
                  TableName: table,
                  Key: inviteKey(invite.id),
                  UpdateExpression: `SET usedAt = :at ${CLOSE}`,
                  ConditionExpression:
                    "attribute_exists(GSI1PK) AND expiresAt > :now",
                  ExpressionAttributeValues: {
                    ":at": { S: at.toISOString() },
                    ":now": { N: String(Math.floor(at.getTime() / 1000)) },
                  },
                },
              },
              {
                Put: {
                  TableName: table,
                  Item: membershipItem(member),
                  ConditionExpression: NEW_ITEM_ONLY,
                },
              },
            ],
          }),
        ),
      ),
  };
}
