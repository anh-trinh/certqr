import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { describe, expect, test } from "vitest";
import { dynamoInvites } from "./dynamo-invites.ts";

const TABLE = "certqr-test-main";
const ID = "a".repeat(64);
const AT = new Date("2026-01-02T03:04:05.000Z");
const NOW = AT.getTime() / 1000;

const INVITE = {
  id: ID,
  workspaceId: "w1",
  email: "kim@example.test",
  role: "issuer",
  expiresAt: 1_800_000_000,
} as const;
const STORED = {
  PK: { S: `INVITE#${ID}` },
  SK: { S: "META" },
  workspaceId: { S: "w1" },
  email: { S: "kim@example.test" },
  role: { S: "issuer" },
  expiresAt: { N: "1800000000" },
};
const PENDING = {
  ...STORED,
  GSI1PK: { S: "WS#w1" },
  GSI1SK: { S: `INVITE#1800000000#${ID}` },
};
const KEY = { PK: { S: `INVITE#${ID}` }, SK: { S: "META" } };
const MEMBER = {
  workspaceId: "w1",
  sub: "sub-kim",
  email: "kim@example.test",
  role: "issuer",
} as const;

function setup(...answers: unknown[]) {
  const sent: { constructor: unknown; input: unknown }[] = [];
  const client = {
    send: (command: { input: unknown }) => {
      sent.push(command);
      const answer = answers.shift() ?? {};
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    },
  } as unknown as DynamoDBClient;
  return { invites: dynamoInvites(client, TABLE), sent };
}

function cancelled(...codes: string[]) {
  return new TransactionCanceledException({
    message: "cancelled",
    $metadata: {},
    CancellationReasons: codes.map((code) => ({ Code: code })),
  });
}

describe("create", () => {
  test("writes one new item that holds the hash and no token", async () => {
    const { invites, sent } = setup();

    await invites.create(INVITE);

    expect(sent[0]).toBeInstanceOf(PutItemCommand);
    expect(sent[0]?.input).toEqual({
      TableName: TABLE,
      Item: PENDING,
      ConditionExpression: "attribute_not_exists(PK)",
    });
  });
});

describe("find", () => {
  test("reads consistently by hash", async () => {
    const { invites, sent } = setup({ Item: PENDING });

    await expect(invites.find(ID)).resolves.toEqual({
      ...INVITE,
      pending: true,
    });
    expect(sent[0]).toBeInstanceOf(GetItemCommand);
    expect(sent[0]?.input).toEqual({
      TableName: TABLE,
      Key: KEY,
      ConsistentRead: true,
    });
  });

  test("marks a used or revoked invite as not pending", async () => {
    const { invites } = setup({ Item: STORED });

    await expect(invites.find(ID)).resolves.toMatchObject({ pending: false });
  });

  test("returns nothing for an unknown hash", async () => {
    const { invites } = setup({});

    await expect(invites.find(ID)).resolves.toBeUndefined();
  });

  test.each([
    ["role", { S: "owner" }],
    ["expiresAt", { S: "soon" }],
  ])("fails loudly on a stored %s it cannot trust", async (name, value) => {
    const { invites } = setup({ Item: { ...PENDING, [name]: value } });

    await expect(invites.find(ID)).rejects.toThrow(name);
  });
});

describe("list pending", () => {
  test("asks for unexpired invites of one workspace, page by page", async () => {
    const next = { PK: { S: "more" } };
    const { invites, sent } = setup(
      { Items: [PENDING], LastEvaluatedKey: next },
      {},
    );

    await expect(invites.listPending("w1", NOW)).resolves.toEqual([
      { ...INVITE, pending: true },
    ]);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBeInstanceOf(QueryCommand);
    expect(sent[1]?.input).toEqual({
      TableName: TABLE,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to",
      ExpressionAttributeValues: {
        ":pk": { S: "WS#w1" },
        ":from": { S: `INVITE#${NOW + 1}` },
        ":to": { S: "INVITE$" },
      },
      ExclusiveStartKey: next,
    });
  });
});

describe("revoke", () => {
  test("closes only a pending invite of that workspace", async () => {
    const { invites, sent } = setup();

    await invites.revoke("w1", ID, AT);

    expect(sent[0]).toBeInstanceOf(UpdateItemCommand);
    expect(sent[0]?.input).toEqual({
      TableName: TABLE,
      Key: KEY,
      UpdateExpression: "SET revokedAt = :at REMOVE GSI1PK, GSI1SK",
      ConditionExpression: "workspaceId = :ws AND attribute_exists(GSI1PK)",
      ExpressionAttributeValues: {
        ":at": { S: AT.toISOString() },
        ":ws": { S: "w1" },
      },
    });
  });

  test("answers not-found when the condition fails", async () => {
    const { invites } = setup(
      new ConditionalCheckFailedException({ message: "no", $metadata: {} }),
    );

    await expect(invites.revoke("w2", ID, AT)).rejects.toMatchObject({
      kind: "not-found",
    });
  });

  test("passes other errors on", async () => {
    const { invites } = setup(new Error("throttled"));

    await expect(invites.revoke("w1", ID, AT)).rejects.toThrow("throttled");
  });
});

describe("accept", () => {
  test("uses the invite and adds the member in one transaction", async () => {
    const { invites, sent } = setup();

    await invites.accept(INVITE, MEMBER, AT);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(TransactWriteItemsCommand);
    expect(sent[0]?.input).toEqual({
      TransactItems: [
        {
          Update: {
            TableName: TABLE,
            Key: KEY,
            UpdateExpression: "SET usedAt = :at REMOVE GSI1PK, GSI1SK",
            ConditionExpression:
              "attribute_exists(GSI1PK) AND expiresAt > :now",
            ExpressionAttributeValues: {
              ":at": { S: AT.toISOString() },
              ":now": { N: String(NOW) },
            },
          },
        },
        {
          Put: {
            TableName: TABLE,
            Item: {
              PK: { S: "WS#w1" },
              SK: { S: "MEMBER#sub-kim" },
              GSI1PK: { S: "USER#sub-kim" },
              GSI1SK: { S: "WS#w1" },
              email: { S: "kim@example.test" },
              role: { S: "issuer" },
            },
            // An existing member keeps their role.
            ConditionExpression: "attribute_not_exists(PK)",
          },
        },
      ],
    });
  });

  test.each([
    ["a used, revoked or expired invite", "ConditionalCheckFailed", "None"],
    ["a caller who is a member already", "None", "ConditionalCheckFailed"],
    ["another accept at the same moment", "TransactionConflict", "None"],
  ])("answers not-found for %s", async (_, first, second) => {
    const { invites } = setup(cancelled(first, second));

    await expect(invites.accept(INVITE, MEMBER, AT)).rejects.toMatchObject({
      kind: "not-found",
    });
  });

  test("passes other cancellations on", async () => {
    const error = cancelled("ThrottlingError", "None");
    const { invites } = setup(error);

    await expect(invites.accept(INVITE, MEMBER, AT)).rejects.toBe(error);
  });
});
