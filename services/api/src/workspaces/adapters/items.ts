import {
  QueryCommand,
  type AttributeValue,
  type DynamoDBClient,
  type QueryCommandInput,
} from "@aws-sdk/client-dynamodb";
import type { Membership } from "../domain/workspace.ts";

// Keys and item types: docs/data-model.md.
export type Item = Record<string, AttributeValue>;

export const NEW_ITEM_ONLY = "attribute_not_exists(PK)";

export const key = (pk: string, sk: string): Item => ({
  PK: { S: pk },
  SK: { S: sk },
});

export function text(item: Item, name: string): string {
  const value = item[name]?.S;
  if (value === undefined) throw new Error(`item has no ${name}`);
  return value;
}

export function membershipItem({
  workspaceId,
  sub,
  email,
  role,
}: Membership): Item {
  return {
    ...key(`WS#${workspaceId}`, `MEMBER#${sub}`),
    GSI1PK: { S: `USER#${sub}` },
    GSI1SK: { S: `WS#${workspaceId}` },
    email: { S: email },
    role: { S: role },
  };
}

export async function queryAll(
  client: DynamoDBClient,
  input: QueryCommandInput,
): Promise<Item[]> {
  const found: Item[] = [];
  let start: Item | undefined;
  do {
    const page = await client.send(
      new QueryCommand({ ...input, ExclusiveStartKey: start }),
    );
    found.push(...(page.Items ?? []));
    start = page.LastEvaluatedKey;
  } while (start);
  return found;
}
