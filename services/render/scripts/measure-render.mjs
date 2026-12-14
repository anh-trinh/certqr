// Times the deployed render function: 10 cold starts, then 20 warm renders.
// The operator runs it: node services/render/scripts/measure-render.mjs [png|pdf]
// It uses the AWS CLI, profile certqr-admin unless AWS_PROFILE says otherwise,
// on the dev stage. It changes one environment variable of the function to force
// cold starts, and puts the variables back.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const FUNCTION = "certqr-dev-render";
const REGION = "ap-southeast-2";
const COUNTS = { cold: 10, warm: 20 };
const VALUES = {
  student_name: "Nova Testwell",
  teacher_name: "Orion Sample",
  course_name: "Game making with Scratch",
  project_title: "Comet Chase",
  skills: "loops, events",
  issue_date: "15 December 2026",
  org_name: "Example Coding Club",
  cert_id: "TEST-0000",
};

export function timesOf(log) {
  const duration = /\bDuration: ([\d.]+) ms/.exec(log);
  if (!duration) throw new Error("no REPORT line in the function log");
  const init = /Init Duration: ([\d.]+) ms/.exec(log);
  return {
    duration: Number(duration[1]),
    init: init ? Number(init[1]) : undefined,
  };
}

export function percentile(times, rank) {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.ceil((rank / 100) * sorted.length) - 1];
}

async function coldStarts(aws, variables, count) {
  const times = [];
  for (let run = 0; run < count; run += 1) {
    await aws.configure({
      ...variables,
      MEASURE_RUN: String(Date.now() + run),
    });
    const { duration, init } = timesOf(await aws.invoke());
    if (init === undefined) throw new Error("that run was not a cold start");
    times.push(init + duration);
  }
  return times;
}

export async function measure(aws, counts) {
  const variables = await aws.configuration();
  try {
    const cold = await coldStarts(aws, variables, counts.cold);
    const warm = [];
    for (let run = 0; run < counts.warm; run += 1) {
      warm.push(timesOf(await aws.invoke()).duration);
    }
    return { cold, warm };
  } finally {
    await aws.configure(variables);
  }
}

function lambda(args) {
  const out = execFileSync(
    "aws",
    ["lambda", ...args, "--region", REGION, "--output", "json"],
    {
      encoding: "utf8",
      env: { AWS_PROFILE: "certqr-admin", ...process.env },
    },
  );
  return out.trim() === "" ? {} : JSON.parse(out);
}

function awsCli(format, dir) {
  const named = ["--function-name", FUNCTION];
  const payload = JSON.stringify({
    templateKey: "library/pixel.html",
    values: VALUES,
    format,
  });
  return {
    configuration: async () =>
      lambda(["get-function-configuration", ...named]).Environment.Variables,
    configure: async (variables) => {
      const environment = JSON.stringify({ Variables: variables });
      lambda([
        "update-function-configuration",
        ...named,
        "--environment",
        environment,
      ]);
      lambda(["wait", "function-updated", ...named]);
    },
    invoke: async () => {
      const answer = lambda([
        "invoke",
        ...named,
        "--cli-binary-format",
        "raw-in-base64-out",
        "--payload",
        payload,
        "--log-type",
        "Tail",
        join(dir, "response.json"),
      ]);
      if (answer.FunctionError) {
        throw new Error(`the render failed: ${answer.FunctionError}`);
      }
      return Buffer.from(answer.LogResult, "base64").toString("utf8");
    },
  };
}

async function main(format = "png") {
  const dir = mkdtempSync(join(tmpdir(), "measure-render-"));
  try {
    const times = await measure(awsCli(format, dir), COUNTS);
    for (const [kind, list] of Object.entries(times)) {
      const p50 = percentile(list, 50).toFixed(0);
      const p95 = percentile(list, 95).toFixed(0);
      console.log(
        `${format} ${kind} (${list.length} runs): p50 ${p50} ms, p95 ${p95} ms`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main(process.argv[2]);
}
