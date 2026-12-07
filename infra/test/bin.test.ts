import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const entry = fileURLToPath(new URL("../bin/certqr.ts", import.meta.url));
// A cold start of Node with aws-cdk-lib can exceed the 5 s default.
const TIMEOUT_MS = 30_000;

function runApp(budgetEmail: string) {
  return spawnSync(process.execPath, [entry], {
    env: { ...process.env, BUDGET_EMAIL: budgetEmail },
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
    "stops without a budget email",
    () => {
      const result = runApp("");

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("Set BUDGET_EMAIL");
    },
    TIMEOUT_MS,
  );
});
