import {
  ConditionalCheckFailedException,
  PutItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, test } from "vitest";
import { hashOf } from "../domain/template.ts";
import { dynamoS3Templates } from "./dynamo-s3-templates.ts";

const TABLE = "certqr-test-main";
const BUCKET = "certqr-test-templates";
const HTML = "<p>{{student_name}}</p>";
const DRAFT = {
  workspaceId: "w1",
  templateId: "t1",
  name: "Space",
  createdAt: "2026-01-02T03:04:05.000Z",
};
const ITEM = {
  PK: { S: "WS#w1" },
  SK: { S: "TPL#t1#V#000002" },
  s3Key: { S: "workspace/w1/templates/t1/v2-u1.html" },
  hash: { S: hashOf(HTML) },
  name: { S: "Space" },
  createdAt: { S: DRAFT.createdAt },
};
const VERSION = { ...DRAFT, version: 2, hash: hashOf(HTML) };

function fake(answers: unknown[]) {
  const sent: { constructor: unknown; input: unknown }[] = [];
  const send = (command: { input: unknown }) => {
    sent.push(command);
    const answer = answers.shift() ?? {};
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer);
  };
  return { sent, send };
}

function setup(dynamoAnswers: unknown[] = [], s3Answers: unknown[] = []) {
  const dynamo = fake(dynamoAnswers);
  const s3 = fake(s3Answers);
  let ids = 0;
  const templates = dynamoS3Templates(
    { send: dynamo.send } as unknown as DynamoDBClient,
    TABLE,
    { send: s3.send } as unknown as S3Client,
    BUCKET,
    () => `u${String((ids += 1))}`,
  );
  return { templates, items: dynamo.sent, objects: s3.sent };
}

const taken = () =>
  new ConditionalCheckFailedException({ message: "no", $metadata: {} });
const named = (name: string) => Object.assign(new Error(name), { name });
const body = (text: string) => ({
  Body: { transformToString: () => Promise.resolve(text) },
});

describe("save", () => {
  test("writes a new object and then a new item", async () => {
    const { templates, items, objects } = setup();

    await expect(templates.save(DRAFT, HTML, 2)).resolves.toEqual(VERSION);

    expect(objects[0]).toBeInstanceOf(PutObjectCommand);
    expect(objects[0]?.input).toEqual({
      Bucket: BUCKET,
      Key: "workspace/w1/templates/t1/v2-u1.html",
      Body: HTML,
      ContentType: "text/html; charset=utf-8",
      IfNoneMatch: "*",
    });
    expect(items[0]).toBeInstanceOf(PutItemCommand);
    expect(items[0]?.input).toEqual({
      TableName: TABLE,
      Item: ITEM,
      ConditionExpression: "attribute_not_exists(PK)",
    });
  });

  test("takes the next number when this one is claimed", async () => {
    const { templates, items, objects } = setup([taken()]);

    const saved = await templates.save(DRAFT, HTML, 1);

    expect(saved.version).toBe(2);
    expect(items).toHaveLength(2);
    expect(objects.map((object) => object.input)).toMatchObject([
      { Key: "workspace/w1/templates/t1/v1-u1.html" },
      { Key: "workspace/w1/templates/t1/v2-u2.html" },
    ]);
  });

  test("answers conflict after three claimed numbers", async () => {
    const { templates, items } = setup([taken(), taken(), taken()]);

    await expect(templates.save(DRAFT, HTML, 1)).rejects.toMatchObject({
      kind: "conflict",
    });
    expect(items).toHaveLength(3);
  });

  test("passes a storage error on and writes no item", async () => {
    const { templates, items } = setup([], [named("SlowDown")]);

    await expect(templates.save(DRAFT, HTML, 1)).rejects.toThrow("SlowDown");
    expect(items).toHaveLength(0);
  });

  // The orphan object a failed save leaves must not block the number.
  test("saves the same number after the item write failed", async () => {
    const { templates, objects } = setup([named("ThrottlingException")]);

    await expect(templates.save(DRAFT, HTML, 2)).rejects.toThrow("Throttling");
    await expect(templates.save(DRAFT, HTML, 2)).resolves.toMatchObject({
      version: 2,
    });
    expect(objects.map((object) => object.input)).toMatchObject([
      { Key: "workspace/w1/templates/t1/v2-u1.html" },
      { Key: "workspace/w1/templates/t1/v2-u2.html" },
    ]);
  });
});

describe("list", () => {
  test("reads every version of a workspace", async () => {
    const { templates, items } = setup([{ Items: [ITEM] }]);

    await expect(templates.list("w1")).resolves.toEqual([VERSION]);
    expect(items[0]?.input).toMatchObject({
      TableName: TABLE,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: {
        ":pk": { S: "WS#w1" },
        ":sk": { S: "TPL#" },
      },
      ConsistentRead: true,
    });
  });

  test("can read one template only", async () => {
    const { templates, items } = setup([{ Items: [] }]);

    await expect(templates.list("w1", "t1")).resolves.toEqual([]);
    expect(items[0]?.input).toMatchObject({
      ExpressionAttributeValues: { ":sk": { S: "TPL#t1#V#" } },
    });
  });
});

describe("find", () => {
  test("returns the version with its HTML and where it is stored", async () => {
    const { templates, objects } = setup([{ Item: ITEM }], [body(HTML)]);

    await expect(templates.find("w1", "t1", 2)).resolves.toEqual({
      ...VERSION,
      html: HTML,
      s3Key: "workspace/w1/templates/t1/v2-u1.html",
    });
    expect(objects[0]).toBeInstanceOf(GetObjectCommand);
    expect(objects[0]?.input).toEqual({
      Bucket: BUCKET,
      Key: "workspace/w1/templates/t1/v2-u1.html",
    });
  });

  test("rejects an object that no longer matches its hash", async () => {
    const { templates } = setup([{ Item: ITEM }], [body("<p>changed</p>")]);

    await expect(templates.find("w1", "t1", 2)).rejects.toThrow("hash");
  });

  test("returns nothing for an unknown version", async () => {
    const { templates, objects } = setup([{}]);

    await expect(templates.find("w1", "t1", 9)).resolves.toBeUndefined();
    expect(objects).toHaveLength(0);
  });
});
