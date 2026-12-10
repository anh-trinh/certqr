import {
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { describe, expect, test } from "vitest";
import { dynamoWorkspaces } from "./dynamo-workspaces.ts";

const TABLE = "certqr-test-main";

const MEMBER_ITEM = {
  PK: { S: "WS#w1" },
  SK: { S: "MEMBER#sub-1" },
  email: { S: "zed@example.test" },
  role: { S: "editor" },
};
const MEMBER = {
  workspaceId: "w1",
  sub: "sub-1",
  email: "zed@example.test",
  role: "editor",
};
const WORKSPACE = { id: "w1", name: "Club", createdAt: "2026-01-02" };
const OWNER = { ...MEMBER, role: "owner" } as const;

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
  return { repository: dynamoWorkspaces(client, TABLE), sent };
}

function cancelled(...codes: string[]) {
  return new TransactionCanceledException({
    message: "cancelled",
    $metadata: {},
    CancellationReasons: codes.map((code) => ({ Code: code })),
  });
}

describe("create", () => {
  test("writes workspace, owner and owned count in one transaction", async () => {
    const { repository, sent } = setup();

    await repository.create(WORKSPACE, OWNER);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(TransactWriteItemsCommand);
    expect(sent[0]?.input).toEqual({
      TransactItems: [
        {
          Put: {
            TableName: TABLE,
            Item: {
              PK: { S: "WS#w1" },
              SK: { S: "META" },
              name: { S: "Club" },
              createdAt: { S: "2026-01-02" },
            },
            ConditionExpression: "attribute_not_exists(PK)",
          },
        },
        {
          Put: {
            TableName: TABLE,
            Item: {
              PK: { S: "WS#w1" },
              SK: { S: "MEMBER#sub-1" },
              GSI1PK: { S: "USER#sub-1" },
              GSI1SK: { S: "WS#w1" },
              email: { S: "zed@example.test" },
              role: { S: "owner" },
            },
            ConditionExpression: "attribute_not_exists(PK)",
          },
        },
        {
          Update: {
            TableName: TABLE,
            Key: { PK: { S: "USER#sub-1" }, SK: { S: "OWNED" } },
            UpdateExpression: "ADD #owned :one",
            ConditionExpression:
              "attribute_not_exists(#owned) OR #owned < :max",
            ExpressionAttributeNames: { "#owned": "owned" },
            ExpressionAttributeValues: {
              ":one": { N: "1" },
              ":max": { N: "5" },
            },
          },
        },
      ],
    });
  });

  const BUSY = () => cancelled("None", "None", "TransactionConflict");

  test("reports a conflict, without retrying, at the owned limit", async () => {
    const { repository, sent } = setup(
      cancelled("None", "None", "ConditionalCheckFailed"),
    );

    await expect(repository.create(WORKSPACE, OWNER)).rejects.toMatchObject({
      kind: "conflict",
    });
    expect(sent).toHaveLength(1);
  });

  test("tries once more when another create holds the owned count", async () => {
    const { repository, sent } = setup(BUSY());

    await expect(repository.create(WORKSPACE, OWNER)).resolves.toBeUndefined();
    expect(sent).toHaveLength(2);
  });

  test("reports a conflict when the owned count is busy twice", async () => {
    const { repository, sent } = setup(BUSY(), BUSY());

    await expect(repository.create(WORKSPACE, OWNER)).rejects.toMatchObject({
      kind: "conflict",
    });
    expect(sent).toHaveLength(2);
  });

  test.each([
    ["another item", cancelled("ConditionalCheckFailed", "None", "None")],
    ["another error", new RangeError("boom")],
  ])("passes on a failure of %s", async (_label, error) => {
    const { repository } = setup(error);

    await expect(repository.create(WORKSPACE, OWNER)).rejects.toBe(error);
  });
});

describe("reads", () => {
  test("gets a membership by its key with a consistent read", async () => {
    const { repository, sent } = setup({ Item: MEMBER_ITEM });

    await expect(repository.findMembership("w1", "sub-1")).resolves.toEqual(
      MEMBER,
    );
    expect(sent[0]).toBeInstanceOf(GetItemCommand);
    expect(sent[0]?.input).toEqual({
      TableName: TABLE,
      Key: { PK: { S: "WS#w1" }, SK: { S: "MEMBER#sub-1" } },
      ConsistentRead: true,
    });
  });

  test("finds nothing when there is no item", async () => {
    const { repository } = setup();

    await expect(
      repository.findMembership("w1", "sub-1"),
    ).resolves.toBeUndefined();
    await expect(repository.findWorkspace("w1")).resolves.toBeUndefined();
  });

  test("gets a workspace from its META item", async () => {
    const { repository, sent } = setup({
      Item: { name: { S: "Club" }, createdAt: { S: "2026-01-02" } },
    });

    await expect(repository.findWorkspace("w1")).resolves.toEqual(WORKSPACE);
    expect(sent[0]?.input).toMatchObject({
      Key: { PK: { S: "WS#w1" }, SK: { S: "META" } },
    });
  });

  test.each([
    ["an unknown role", { ...MEMBER_ITEM, role: { S: "admin" } }],
    ["no role", { ...MEMBER_ITEM, role: { N: "1" } }],
  ])("refuses a membership with %s", async (_label, item) => {
    const { repository } = setup({ Item: item });

    await expect(repository.findMembership("w1", "sub-1")).rejects.toThrow(
      "role",
    );
  });

  test("lists members by key, following every page", async () => {
    const next = { PK: { S: "WS#w1" }, SK: { S: "MEMBER#sub-1" } };
    const { repository, sent } = setup(
      { Items: [MEMBER_ITEM], LastEvaluatedKey: next },
      { Items: [MEMBER_ITEM] },
    );

    await expect(repository.listMembers("w1")).resolves.toEqual([
      MEMBER,
      MEMBER,
    ]);
    expect(sent).toHaveLength(2);
    expect(sent.every((command) => command instanceof QueryCommand)).toBe(true);
    expect(sent[1]?.input).toEqual({
      TableName: TABLE,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: {
        ":pk": { S: "WS#w1" },
        ":sk": { S: "MEMBER#" },
      },
      ExclusiveStartKey: next,
    });
  });

  test("lists my memberships from GSI1", async () => {
    const { repository, sent } = setup({ Items: [MEMBER_ITEM] });

    await expect(repository.listMembershipsOf("sub-1")).resolves.toEqual([
      MEMBER,
    ]);
    expect(sent[0]?.input).toMatchObject({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :sk)",
      ExpressionAttributeValues: {
        ":pk": { S: "USER#sub-1" },
        ":sk": { S: "WS#" },
      },
    });
  });
});
