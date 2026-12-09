import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const entry = fileURLToPath(new URL("../bin/certqr.ts", import.meta.url));
// A cold start of Node with aws-cdk-lib can exceed the 5 s default.
const TIMEOUT_MS = 30_000;

// Bundling the API function writes a progress line to stderr and takes about
// 5 s. The API stack test bundles it for real; here it would hide a warning.
const SKIP_BUNDLING = JSON.stringify({ "aws:cdk:bundling-stacks": [] });

function runApp(budgetEmail: string, env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [entry], {
    env: {
      ...process.env,
      CDK_CONTEXT_JSON: SKIP_BUNDLING,
      ...env,
      BUDGET_EMAIL: budgetEmail,
    },
    encoding: "utf8",
  });
}

describe("the app entry point, run by Node as cdk.json does", () => {
  test(
    "starts with a budget email",
    () => {
      const result = runApp("alerts@example.test");

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
    },
    TIMEOUT_MS,
  );

  test(
    "synthesises the dev stage and no other",
    () => {
      const outdir = mkdtempSync(join(tmpdir(), "certqr-cdk-"));
      try {
        const result = runApp("alerts@example.test", { CDK_OUTDIR: outdir });

        expect(result.status).toBe(0);
        expect(
          readdirSync(outdir).filter((name) => name.startsWith("assembly-")),
        ).toEqual(["assembly-Dev"]);
      } finally {
        rmSync(outdir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  test(
    "stops without a budget email",
    () => {
      const result = runApp("");

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("Set BUDGET_EMAIL");
    },
    TIMEOUT_MS,
  );
});
