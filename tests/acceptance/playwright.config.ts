import { defineConfig, devices } from "@playwright/test";

// Run it with "node tools/acceptance.mjs", which checks the address first.
const baseURL = process.env["ACCEPTANCE_BASE_URL"];
if (!baseURL) throw new Error("ACCEPTANCE_BASE_URL is not set");

export default defineConfig({
  testDir: ".",
  // Not .test.ts or .spec.ts, so Vitest does not collect these files.
  testMatch: "**/*.e2e.ts",
  forbidOnly: !!process.env["CI"],
  // The tests share four users and their workspaces.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "./reporter.ts",
  // A trace, a video or an error page can hold a password or a token.
  preserveOutput: "never",
  use: { baseURL, trace: "off", video: "off", screenshot: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
