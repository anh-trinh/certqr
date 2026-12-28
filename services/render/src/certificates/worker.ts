// The issue queue's side of the render function: one certificate per message.
import { createHash } from "node:crypto";
import { joinFirstPages } from "./class-pdf.ts";
import { certificateValues, type CertificateData } from "./domain/values.ts";
import type { Format, Rendered } from "./render.ts";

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
    bytes: number,
  ): Promise<void>;
  // The certificate IDs of a claimed class PDF, in page order. Undefined when
  // there is nothing to build.
  classPdf(jobId: string): Promise<string[] | undefined>;
  classPdfStored(jobId: string, at: string, bytes: number): Promise<void>;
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
    format: Format,
  ) => Promise<Rendered>;
  readFile: (key: string) => Promise<Uint8Array>;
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

// One certificate, or the class PDF of a job (no certificateId).
function parseMessage(body: string) {
  const { jobId, certificateId, classPdf, ...rest } = JSON.parse(
    body,
  ) as Record<string, unknown>;
  const isClassPdf = classPdf === true && certificateId === undefined;
  const isCertificate =
    classPdf === undefined &&
    typeof certificateId === "string" &&
    CERTIFICATE_ID.test(certificateId);
  if (
    typeof jobId !== "string" ||
    !JOB_ID.test(jobId) ||
    !(isClassPdf || isCertificate) ||
    Object.keys(rest).length > 0
  ) {
    throw new Error("message is not an issue message");
  }
  return { jobId, certificateId: certificateId as string | undefined };
}

export function createIssueWorker(dependencies: WorkerDependencies) {
  const { records, readTemplate, renderPage, readFile, writeFile, now } =
    dependencies;

  async function issue(jobId: string, certificateId: string) {
    const work = await records.load(jobId, certificateId);
    if (!work) return;
    const html = await readTemplate(work.templateKey);
    if (createHash("sha256").update(html, "utf8").digest("hex") !== work.hash) {
      throw new Error("template does not match its hash");
    }
    const values = certificateValues(certificateId, work);
    const { bytes } = await renderPage(html, values, "png");
    await writeFile(`certs/${certificateId}.png`, bytes, "image/png");
    // The page of the class PDF, made here so that joining needs no browser.
    const page = await renderPage(html, values, "pdf");
    await writeFile(
      `certs/${certificateId}.pdf`,
      page.bytes,
      "application/pdf",
    );
    await records.issued(
      jobId,
      work.classId,
      certificateId,
      now().toISOString(),
      bytes.length,
    );
  }

  async function classPdf(jobId: string) {
    const ids = await records.classPdf(jobId);
    if (!ids) return;
    const pages = await Promise.all(
      ids.map((id) => readFile(`certs/${id}.pdf`)),
    );
    const bytes = await joinFirstPages(pages);
    await writeFile(`classes/${jobId}/class.pdf`, bytes, "application/pdf");
    await records.classPdfStored(jobId, now().toISOString(), bytes.length);
  }

  return async (event: QueueEvent) => {
    const batchItemFailures: { itemIdentifier: string }[] = [];
    for (const { messageId, body, attributes } of event.Records) {
      let message: ReturnType<typeof parseMessage> | undefined;
      try {
        message = parseMessage(body);
        const { jobId, certificateId } = message;
        await (certificateId ? issue(jobId, certificateId) : classPdf(jobId));
      } catch (error) {
        batchItemFailures.push({ itemIdentifier: messageId });
        // The name only: a message could carry a child's name.
        const code = error instanceof Error ? error.name : "Error";
        console.error(JSON.stringify({ messageId, code }));
        // A task that will be tried again is still pending, not failed.
        const last = Number(attributes.ApproximateReceiveCount) >= MAX_RECEIVES;
        // A class PDF has no task: the API calls it failed after a while.
        if (message?.certificateId && last) {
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
