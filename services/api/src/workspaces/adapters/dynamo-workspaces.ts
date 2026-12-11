import {
  GetItemCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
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
import {
  key,
  membershipItem,
  NEW_ITEM_ONLY,
  queryAll,
  text,
  type Item,
} from "./items.ts";

// Position of the owned count in the create transaction.
const OWNED_COUNT_INDEX = 2;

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
  owner: Membership,
): TransactWriteItemsCommand {
  const { sub } = owner;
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
      put(membershipItem(owner)),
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
    const items = await queryAll(client, { TableName: table, ...input });
    return items.map(toMembership);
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
