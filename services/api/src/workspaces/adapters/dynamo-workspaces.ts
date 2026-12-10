import {
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  type AttributeValue,
  type DynamoDBClient,
  type QueryCommandInput,
} from "@aws-sdk/client-dynamodb";
import { DomainError } from "../../shared/domain/errors.ts";
import type { WorkspaceRepository } from "../domain/repository.ts";
import {
  MAX_OWNED_WORKSPACES,
  ROLES,
  type Membership,
  type Workspace,
} from "../domain/workspace.ts";

// Keys and item types: docs/data-model.md.
type Item = Record<string, AttributeValue>;

const NEW_ITEM_ONLY = "attribute_not_exists(PK)";
// Position of the owned count in the create transaction.
const OWNED_COUNT_INDEX = 2;

const key = (pk: string, sk: string): Item => ({
  PK: { S: pk },
  SK: { S: sk },
});

function text(item: Item, name: string): string {
  const value = item[name]?.S;
  if (value === undefined) throw new Error(`item has no ${name}`);
  return value;
}

function toMembership(item: Item): Membership {
  const stored = text(item, "role");
  const role = ROLES.find((known) => known === stored);
  if (!role) throw new Error("item has an unknown role");
  return {
    workspaceId: text(item, "PK").slice("WS#".length),
    sub: text(item, "SK").slice("MEMBER#".length),
    email: text(item, "email"),
    role,
  };
}

function createCommand(
  table: string,
  { id, name, createdAt }: Workspace,
  { sub, email, role }: Membership,
): TransactWriteItemsCommand {
  const put = (item: Item) => ({
    Put: { TableName: table, Item: item, ConditionExpression: NEW_ITEM_ONLY },
  });
  return new TransactWriteItemsCommand({
    TransactItems: [
      put({
        ...key(`WS#${id}`, "META"),
        name: { S: name },
        createdAt: { S: createdAt },
      }),
      put({
        ...key(`WS#${id}`, `MEMBER#${sub}`),
        GSI1PK: { S: `USER#${sub}` },
        GSI1SK: { S: `WS#${id}` },
        email: { S: email },
        role: { S: role },
      }),
      {
        Update: {
          TableName: table,
          Key: key(`USER#${sub}`, "OWNED"),
          UpdateExpression: "ADD #owned :one",
          ConditionExpression: "attribute_not_exists(#owned) OR #owned < :max",
          ExpressionAttributeNames: { "#owned": "owned" },
          ExpressionAttributeValues: {
            ":one": { N: "1" },
            ":max": { N: String(MAX_OWNED_WORKSPACES) },
          },
        },
      },
    ],
  });
}

// Why the owned count cancelled the transaction, if it did.
function ownedCountCode(error: unknown): string | undefined {
  return error instanceof TransactionCanceledException
    ? error.CancellationReasons?.[OWNED_COUNT_INDEX]?.Code
    : undefined;
}

export function dynamoWorkspaces(
  client: DynamoDBClient,
  table: string,
): WorkspaceRepository {
  async function get(pk: string, sk: string): Promise<Item | undefined> {
    const { Item } = await client.send(
      new GetItemCommand({
        TableName: table,
        Key: key(pk, sk),
        // A new or removed member must count at once.
        ConsistentRead: true,
      }),
    );
    return Item;
  }

  async function queryMemberships(
    input: Omit<QueryCommandInput, "TableName">,
  ): Promise<Membership[]> {
    const found: Membership[] = [];
    let start: Item | undefined;
    do {
      const page = await client.send(
        new QueryCommand({
          TableName: table,
          ...input,
          ExclusiveStartKey: start,
        }),
      );
      found.push(...(page.Items ?? []).map(toMembership));
      start = page.LastEvaluatedKey;
    } while (start);
    return found;
  }

  return {
    async create(workspace, owner) {
      const send = () => client.send(createCommand(table, workspace, owner));
      try {
        // Busy means the same user is creating twice at once, not that the
        // limit is reached, so try once more.
        await send().catch((error: unknown) => {
          if (ownedCountCode(error) !== "TransactionConflict") throw error;
          return send();
        });
      } catch (error) {
        const code = ownedCountCode(error);
        if (
          code === "ConditionalCheckFailed" ||
          code === "TransactionConflict"
        ) {
          throw new DomainError("conflict");
        }
        throw error;
      }
    },
    async findMembership(workspaceId, sub) {
      const item = await get(`WS#${workspaceId}`, `MEMBER#${sub}`);
      return item && toMembership(item);
    },
    async findWorkspace(workspaceId) {
      const item = await get(`WS#${workspaceId}`, "META");
      return (
        item && {
          id: workspaceId,
          name: text(item, "name"),
          createdAt: text(item, "createdAt"),
        }
      );
    },
    listMembershipsOf: (sub) =>
      queryMemberships({
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `USER#${sub}` },
          ":sk": { S: "WS#" },
        },
      }),
    listMembers: (workspaceId) =>
      queryMemberships({
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": { S: `WS#${workspaceId}` },
          ":sk": { S: "MEMBER#" },
        },
      }),
  };
}
