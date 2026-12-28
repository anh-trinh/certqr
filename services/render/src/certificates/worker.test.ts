import { createHash } from "node:crypto";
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

function setup(overrides: { html?: string; fail?: string } = {}) {
  const calls: unknown[][] = [];
  const records: CertificateRecords = {
    load: async (_jobId, id) => (id === BEN ? undefined : work),
    issued: async (...args) => void calls.push(["issued", ...args]),
    failed: async (...args) => void calls.push(["failed", ...args]),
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
    ["issued", "job-1", "class-1", ADA, NOW.toISOString()],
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
