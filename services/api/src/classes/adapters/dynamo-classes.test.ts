import {
  ConditionalCheckFailedException,
  GetItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { describe, expect, test } from "vitest";
import { dynamoClasses } from "./dynamo-classes.ts";

const TABLE = "certqr-test-main";
const ROW = {
  givenName: "Mai",
  familyName: "Tran",
  scratchUrl: "u",
  projectTitle: "Cat Game",
};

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
  return { repository: dynamoClasses(client, TABLE), sent };
}

const failedCondition = () =>
  new ConditionalCheckFailedException({ message: "no", $metadata: {} });

describe("addStudents", () => {
  test("puts every student in one transaction that never overwrites", async () => {
    const { repository, sent } = setup();

    await repository.addStudents("c1", [
      { ...ROW, id: "s1", status: "pending" },
      { ...ROW, id: "s2", status: "pending" },
    ]);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(TransactWriteItemsCommand);
    expect(sent[0]?.input).toMatchObject({
      TransactItems: [
        {
          Put: {
            ConditionExpression: "attribute_not_exists(PK)",
            Item: { PK: { S: "CLASS#c1" }, SK: { S: "CERT#s1" } },
          },
        },
        { Put: { Item: { SK: { S: "CERT#s2" } } } },
      ],
    });
  });

  const cancelled = (...codes: string[]) =>
    new TransactionCanceledException({
      message: "x",
      $metadata: {},
      CancellationReasons: codes.map((code) => ({ Code: code })),
    });
  const addOne = (repository: ReturnType<typeof setup>["repository"]) =>
    repository.addStudents("c1", [{ ...ROW, id: "s1", status: "pending" }]);

  test("turns an ID that exists already into a conflict", async () => {
    const { repository } = setup(cancelled("None", "ConditionalCheckFailed"));
    await expect(addOne(repository)).rejects.toMatchObject({
      kind: "conflict",
    });
  });

  test.each(["ThrottlingError", "TransactionConflict"])(
    "does not call %s a conflict",
    async (code) => {
      const failure = cancelled(code);
      const { repository } = setup(failure);
      await expect(addOne(repository)).rejects.toBe(failure);
    },
  );
});

describe("updateStudent", () => {
  test("sets the four fields while the student is pending", async () => {
    const { repository, sent } = setup();

    await repository.updateStudent("c1", "s1", ROW);

    expect(sent[0]).toBeInstanceOf(UpdateItemCommand);
    expect(sent[0]?.input).toMatchObject({
      Key: { PK: { S: "CLASS#c1" }, SK: { S: "CERT#s1" } },
      UpdateExpression:
        "SET givenName = :given, familyName = :family, scratchUrl = :url, projectTitle = :title",
      ConditionExpression: "attribute_exists(PK) AND #status = :pending",
      ExpressionAttributeValues: {
        ":pending": { S: "pending" },
        ":given": { S: "Mai" },
        ":family": { S: "Tran" },
        ":url": { S: "u" },
        ":title": { S: "Cat Game" },
      },
    });
  });

  test("says not-found when nothing is there", async () => {
    const { repository } = setup(failedCondition(), {});
    await expect(
      repository.updateStudent("c1", "s1", ROW),
    ).rejects.toMatchObject({ kind: "not-found" });
  });
});

describe("listStudents", () => {
  test("reads one class and leaves out removed students", async () => {
    const item = (id: string, status: string) => ({
      PK: { S: "CLASS#c1" },
      SK: { S: `CERT#${id}` },
      givenName: { S: "Mai" },
      familyName: { S: "" },
      scratchUrl: { S: "u" },
      projectTitle: { S: "Cat Game" },
      status: { S: status },
    });
    // A removed student has no name, link or title left to read.
    const removed = {
      PK: { S: "CLASS#c1" },
      SK: { S: "CERT#s2" },
      status: { S: "removed" },
    };
    const { repository, sent } = setup({
      Items: [item("s1", "pending"), removed],
    });

    const found = await repository.listStudents("c1");

    expect(sent[0]).toBeInstanceOf(QueryCommand);
    expect(found.map(({ id }) => id)).toEqual(["s1"]);
  });

  test("reads a student saved before titles were kept", async () => {
    const { repository } = setup({
      Items: [
        {
          PK: { S: "CLASS#c1" },
          SK: { S: "CERT#s1" },
          givenName: { S: "Mai" },
          familyName: { S: "" },
          scratchUrl: { S: "u" },
          status: { S: "pending" },
        },
      ],
    });

    const [student] = await repository.listStudents("c1");

    expect(student?.projectTitle).toBe("");
  });
});

describe("removeStudent", () => {
  test("erases the names, the link and the title and keeps the item", async () => {
    const { repository, sent } = setup();

    await repository.removeStudent("c1", "s1");

    expect(sent[0]).toBeInstanceOf(UpdateItemCommand);
    expect(sent[0]?.input).toMatchObject({
      UpdateExpression:
        "SET #status = :removed REMOVE givenName, familyName, scratchUrl, projectTitle",
      ConditionExpression: "attribute_exists(PK) AND #status = :pending",
    });
  });

  test("says not-found when nothing is there", async () => {
    const { repository, sent } = setup(failedCondition(), {});
    await expect(repository.removeStudent("c1", "s1")).rejects.toMatchObject({
      kind: "not-found",
    });
    expect(sent[1]).toBeInstanceOf(GetItemCommand);
  });

  test.each(["updateStudent", "removeStudent"] as const)(
    "%s treats a removed student as not-found, not a conflict",
    async (method) => {
      const { repository } = setup(failedCondition(), {
        Item: { status: { S: "removed" } },
      });
      const run =
        method === "updateStudent"
          ? repository.updateStudent("c1", "s1", ROW)
          : repository.removeStudent("c1", "s1");
      await expect(run).rejects.toMatchObject({ kind: "not-found" });
    },
  );

  test("says conflict when the certificate is already issued", async () => {
    const { repository } = setup(failedCondition(), {
      Item: { status: { S: "issued" } },
    });
    await expect(
      repository.updateStudent("c1", "s1", ROW),
    ).rejects.toMatchObject({ kind: "conflict" });
  });
});

describe("find", () => {
  test("does not return a class that is being deleted", async () => {
    const { repository } = setup({
      Item: {
        PK: { S: "WS#w1" },
        SK: { S: "CLASS#c1" },
        status: { S: "deleting" },
      },
    });
    await expect(repository.find("w1", "c1")).resolves.toBeUndefined();
  });
});
