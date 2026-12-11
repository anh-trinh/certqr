import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";

const TAIL_LINES = 30;
const fast = process.argv.includes("--fast");
const steps = [
  "format:check",
  "lint",
  "typecheck",
  "depcruise",
  fast ? "test:fast" : "test",
];
// Needs a Chromium download, so only on request; CI runs it in its own job.
if (process.argv.includes("--e2e")) steps.push("e2e");

mkdirSync(".logs", { recursive: true });

function run(step) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(`pnpm run ${step}`, {
      shell: true,
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    // A spawn failure or a signal kill has no exit code; report it as 1, never as success.
    child.on("error", (error) =>
      resolve({ code: 1, output: `${output}${error.message}\n`, started }),
    );
    child.on("close", (code) => resolve({ code: code ?? 1, output, started }));
  });
}

let failed = false;
for (const step of steps) {
  const { code, output: raw, started } = await run(step);
  // Child tools colour output even without a TTY; strip it so logs and tails stay plain.
  const output = stripVTControlCharacters(raw);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const logName = step.replace(":", "-");
  writeFileSync(`.logs/${logName}.log`, output);
  if (code === 0) {
    console.log(`PASS ${step} (${seconds} s)`);
    continue;
  }
  failed = true;
  console.log(`FAIL ${step} (exit ${code})`);
  console.log(output.trimEnd().split("\n").slice(-TAIL_LINES).join("\n"));
}
process.exit(failed ? 1 : 0);
