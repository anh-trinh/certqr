// The issue queue's side of the render function: one certificate per message.
import { createHash } from "node:crypto";
import { certificateValues, type CertificateData } from "./domain/values.ts";
import type { Rendered } from "./render.ts";

export interface Work extends CertificateData {
  classId: string;
  templateKey: string;
  hash: string;
}

export interface CertificateRecords {
  // Undefined when there is nothing left to render.
  load(jobId: string, certificateId: string): Promise<Work | undefined>;
  issued(
    jobId: string,
    classId: string,
    certificateId: string,
    at: string,
  ): Promise<void>;
  failed(
    jobId: string,
    certificateId: string,
    errorCode: string,
    at: string,
  ): Promise<void>;
}

export interface WorkerDependencies {
  records: CertificateRecords;
  readTemplate: (key: string) => Promise<string>;
  renderPage: (
    html: string,
    values: Record<string, string>,
    format: "png",
  ) => Promise<Rendered>;
  writeFile: (
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Promise<void>;
  now: () => Date;
}

export interface QueueEvent {
  Records: {
    messageId: string;
    body: string;
    attributes: { ApproximateReceiveCount: string };
  }[];
}

// The queue dead-letters a message after this many receives.
export const MAX_RECEIVES = 3;

// Both go into table keys, so nothing that could shape a key gets through.
const JOB_ID = /^[\w-]{1,64}$/;
const CERTIFICATE_ID = /^[A-Z2-7]{26}$/;

function parseMessage(body: string) {
  const { jobId, certificateId, ...rest } = JSON.parse(body) as Record<
    string,
    unknown
  >;
  if (
    typeof jobId !== "string" ||
    typeof certificateId !== "string" ||
    !JOB_ID.test(jobId) ||
    !CERTIFICATE_ID.test(certificateId) ||
    Object.keys(rest).length > 0
  ) {
    throw new Error("message is not an issue message");
  }
  return { jobId, certificateId };
}

export function createIssueWorker(dependencies: WorkerDependencies) {
  const { records, readTemplate, renderPage, writeFile, now } = dependencies;

  async function issue(jobId: string, certificateId: string) {
    const work = await records.load(jobId, certificateId);
    if (!work) return;
    const html = await readTemplate(work.templateKey);
    if (createHash("sha256").update(html, "utf8").digest("hex") !== work.hash) {
      throw new Error("template does not match its hash");
    }
    const { bytes } = await renderPage(
      html,
      certificateValues(certificateId, work),
      "png",
    );
    await writeFile(`certs/${certificateId}.png`, bytes, "image/png");
    await records.issued(
      jobId,
      work.classId,
      certificateId,
      now().toISOString(),
    );
  }

  return async (event: QueueEvent) => {
    const batchItemFailures: { itemIdentifier: string }[] = [];
    for (const { messageId, body, attributes } of event.Records) {
      let message: ReturnType<typeof parseMessage> | undefined;
      try {
        message = parseMessage(body);
        await issue(message.jobId, message.certificateId);
      } catch (error) {
        batchItemFailures.push({ itemIdentifier: messageId });
        // The name only: a message could carry a child's name.
        const code = error instanceof Error ? error.name : "Error";
        console.error(JSON.stringify({ messageId, code }));
        // A task that will be tried again is still pending, not failed.
        const last = Number(attributes.ApproximateReceiveCount) >= MAX_RECEIVES;
        if (message && last) {
          await records.failed(
            message.jobId,
            message.certificateId,
            code,
            now().toISOString(),
          );
        }
      }
    }
    return { batchItemFailures };
  };
}
