import type { SQSClient } from "@aws-sdk/client-sqs";
import { describe, expect, test } from "vitest";
import { sqsQueue } from "./sqs-queue.ts";

const URL = "https://sqs.example.test/certqr-test-issue";

function setup(answer: unknown = {}) {
  const sent: { input: { Entries: unknown[] } }[] = [];
  const client = {
    send: (command: { input: { Entries: unknown[] } }) => {
      sent.push(command);
      return Promise.resolve(answer);
    },
  } as unknown as SQSClient;
  return { queue: sqsQueue(client, URL), sent };
}

const messages = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    jobId: "j1",
    certificateId: `C${String(i)}`,
  }));

describe("sqsQueue", () => {
  test("sends IDs only, ten messages to a batch", async () => {
    const { queue, sent } = setup();

    await queue(messages(12));

    expect(sent.map((c) => c.input.Entries.length)).toEqual([10, 2]);
    expect(sent[0]?.input).toMatchObject({ QueueUrl: URL });
    expect(sent[0]?.input.Entries[0]).toEqual({
      Id: "C0",
      MessageBody: JSON.stringify({ jobId: "j1", certificateId: "C0" }),
    });
  });

  test("fails when any message is not accepted", async () => {
    const { queue } = setup({ Failed: [{ Id: "C0" }] });

    await expect(queue(messages(1))).rejects.toThrow("not queued");
  });
});
