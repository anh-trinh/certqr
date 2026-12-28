import { SendMessageBatchCommand, type SQSClient } from "@aws-sdk/client-sqs";
import type { IssueQueue } from "../domain/repository.ts";

const BATCH = 10;

export function sqsQueue(client: SQSClient, url: string): IssueQueue {
  return async (messages) => {
    for (let start = 0; start < messages.length; start += BATCH) {
      const { Failed } = await client.send(
        new SendMessageBatchCommand({
          QueueUrl: url,
          Entries: messages.slice(start, start + BATCH).map((message) => ({
            Id:
              "certificateId" in message ? message.certificateId : "class-pdf",
            MessageBody: JSON.stringify(message),
          })),
        }),
      );
      if (Failed?.length) throw new Error("some messages were not queued");
    }
  };
}
