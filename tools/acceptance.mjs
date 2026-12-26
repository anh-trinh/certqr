// Runs the acceptance tests against a deployed app.
// Usage: node tools/acceptance.mjs --base https://<host> --tag @M1.2
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readArgs } from "./acceptance-args.mjs";

function run({ base, grep }) {
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const config = "tests/acceptance/playwright.config.ts";
  // No shell, so the pattern reaches Playwright as it is.
  const { status, error } = spawnSync(
    process.execPath,
    [cli, "test", "--config", config, "--grep", grep],
    { stdio: "inherit", env: { ...process.env, ACCEPTANCE_BASE_URL: base } },
  );
  if (error) throw error;
  // A run stopped by a signal has no status; it did not pass.
  return status ?? 1;
}

try {
  process.exitCode = run(readArgs(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
