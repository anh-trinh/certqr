import { defineConfig, devices } from "@playwright/test";

const URL = "http://localhost:5173";

export default defineConfig({
  testDir: "apps/web/e2e",
  // Not .test.ts or .spec.ts, so Vitest does not collect these files.
  testMatch: "**/*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: URL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Drives its own Chromium, to run hostile templates through the renderer.
    { name: "render", testDir: "services/render/e2e" },
  ],
  webServer: {
    command: "pnpm --filter web dev",
    url: URL,
    reuseExistingServer: !process.env.CI,
  },
});
