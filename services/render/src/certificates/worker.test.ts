import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { expect, test } from "vitest";
import {
  createIssueWorker,
  type CertificateRecords,
  type Work,
} from "./worker.ts";

const HTML = "<p>{{student_name}}, {{issue_date}}, {{cert_id}}</p>";
const ADA = "A".repeat(26);
const BEN = "B".repeat(26);
const NOW = new Date("2026-12-27T01:00:00.000Z");

const work: Work = {
  classId: "class-1",
  templateKey: "workspace/ws-1/templates/tpl-1/v1-x.html",
  hash: createHash("sha256").update(HTML).digest("hex"),
  givenName: "Ada",
  familyName: "Example",
  projectTitle: "Space Maze",
  className: "Scratch Club",
  teacherName: "Alex Rivers",
  issueDate: "2026-12-16",
  orgName: "Sample Coding Club",
};

function setup(
  overrides: {
    html?: string;
    fail?: string;
    classPdf?: string[];
    files?: Record<string, Uint8Array>;
  } = {},
) {
  const calls: unknown[][] = [];
  const records: CertificateRecords = {
    load: async (_jobId, id) => (id === BEN ? undefined : work),
    issued: async (...args) => void calls.push(["issued", ...args]),
    failed: async (...args) => void calls.push(["failed", ...args]),
    classPdf: async () => overrides.classPdf,
    classPdfStored: async (...args) => void calls.push(["pdf", ...args]),
  };
  const worker = createIssueWorker({
    records,
    readTemplate: async () => overrides.html ?? HTML,
    renderPage: async (html, values) => {
      if (overrides.fail === values["cert_id"]) {
        throw new TypeError("Ada Example is in this message");
      }
      calls.push(["render", html, values]);
      return { bytes: new Uint8Array([1]), blocked: 0 };
    },
    writeFile: async (...args) => void calls.push(["write", ...args]),
    readFile: async (key) => {
      const bytes = overrides.files?.[key];
      if (!bytes) throw new Error("no such file");
      return bytes;
    },
    now: () => NOW,
  });
  return { worker, calls };
}

const record = (messageId: string, body: unknown, receive = 3) => ({
  messageId,
  attributes: { ApproximateReceiveCount: String(receive) },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const message = (certificateId: string) =>
  record(`m-${certificateId[0]}`, { jobId: "job-1", certificateId });

test("renders a pending certificate, stores it and marks it issued", async () => {
  const { worker, calls } = setup();

  const result = await worker({ Records: [message(ADA)] });

  expect(result).toEqual({ batchItemFailures: [] });
  expect(calls).toEqual([
    [
      "render",
      HTML,
      expect.objectContaining({
        student_name: "Ada Example",
        issue_date: "16 December 2026",
        cert_id: ADA,
        course_name: "Scratch Club",
        teacher_name: "Alex Rivers",
        org_name: "Sample Coding Club",
        project_title: "Space Maze",
      }),
    ],
    ["write", `certs/${ADA}.png`, new Uint8Array([1]), "image/png"],
    ["render", HTML, expect.objectContaining({ cert_id: ADA })],
    ["write", `certs/${ADA}.pdf`, new Uint8Array([1]), "application/pdf"],
    ["issued", "job-1", "class-1", ADA, NOW.toISOString(), 1],
  ]);
});

test("renders nothing for a certificate that needs no work", async () => {
  const { worker, calls } = setup();

  const result = await worker({ Records: [message(BEN)] });

  expect(result).toEqual({ batchItemFailures: [] });
  expect(calls).toEqual([]);
});

test("reports only the failed message and records the error code alone", async () => {
  const other = "C".repeat(26);
  const { worker, calls } = setup({ fail: ADA });

  const result = await worker({ Records: [message(ADA), message(other)] });

  expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m-A" }] });
  expect(calls).toContainEqual([
    "failed",
    "job-1",
    ADA,
    "TypeError",
    NOW.toISOString(),
  ]);
  expect(
    JSON.stringify(calls.filter(([name]) => name === "failed")),
  ).not.toMatch("Example");
  expect(calls.map(([name]) => name)).toContain("issued");
});

test("leaves a task pending while the queue will deliver it again", async () => {
  const { worker, calls } = setup({ fail: ADA });

  const result = await worker({
    Records: [record("m-A", { jobId: "job-1", certificateId: ADA }, 2)],
  });

  expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m-A" }] });
  expect(calls.map(([name]) => name)).not.toContain("failed");
});

test("does not render a template that differs from its saved hash", async () => {
  const { worker, calls } = setup({ html: "<p>changed</p>" });

  const result = await worker({ Records: [message(ADA)] });

  expect(result.batchItemFailures).toHaveLength(1);
  expect(calls.map(([name]) => name)).toEqual(["failed"]);
});

test.each([
  ["not JSON", "{"],
  ["an extra field", { jobId: "job-1", certificateId: ADA, key: "library/x" }],
  ["a bad certificate ID", { jobId: "job-1", certificateId: "../x" }],
  ["a bad job ID", { jobId: "a#b", certificateId: ADA }],
])("fails a message with %s without touching any record", async (_, body) => {
  const { worker, calls } = setup();

  const result = await worker({ Records: [record("m-1", body)] });

  expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m-1" }] });
  expect(calls).toEqual([]);
});

// Page widths tell the sources apart; the second page stands for overflow.
async function pdfOf(...widths: number[]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (const width of widths) document.addPage([width, 500]);
  return document.save();
}
const classPdf = record("m-1", { jobId: "job-1", classPdf: true });

test("joins the first page of each certificate, in the order listed", async () => {
  const { worker, calls } = setup({
    classPdf: [BEN, ADA],
    files: {
      [`certs/${ADA}.pdf`]: await pdfOf(101),
      [`certs/${BEN}.pdf`]: await pdfOf(102, 999),
    },
  });

  expect(await worker({ Records: [classPdf] })).toEqual({
    batchItemFailures: [],
  });

  const [, key, bytes, type] = calls[0] as [string, string, Uint8Array, string];
  expect([key, type]).toEqual(["classes/job-1/class.pdf", "application/pdf"]);
  const pages = (await PDFDocument.load(bytes)).getPages();
  expect(pages.map((page) => page.getWidth())).toEqual([102, 101]);
  expect(calls[1]).toEqual(["pdf", "job-1", NOW.toISOString(), bytes.length]);
});

test("does nothing for a class PDF that is not wanted", async () => {
  const { worker, calls } = setup();

  expect(await worker({ Records: [classPdf] })).toEqual({
    batchItemFailures: [],
  });
  expect(calls).toEqual([]);
});

test("reports a class PDF it could not build, without failing a task", async () => {
  const { worker, calls } = setup({ classPdf: [ADA] });

  expect(await worker({ Records: [classPdf] })).toEqual({
    batchItemFailures: [{ itemIdentifier: "m-1" }],
  });
  expect(calls).toEqual([]);
});
