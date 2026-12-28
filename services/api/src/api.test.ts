import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const SETTINGS = {
  TABLE_NAME: "certqr-test-main",
  APP_URL: "https://app.example.test",
  TEMPLATES_BUCKET: "certqr-test-templates",
  FILES_BUCKET: "certqr-test-files",
  RENDER_FUNCTION: "certqr-test-render",
  ISSUE_QUEUE_URL: "https://sqs.example.test/certqr-test-issue",
};

test.each(Object.keys(SETTINGS))("does not start without %s", async (name) => {
  for (const [key, value] of Object.entries(SETTINGS)) {
    vi.stubEnv(key, value);
  }
  vi.stubEnv(name, "");

  await expect(import("./api.ts")).rejects.toThrow(name);
});

test("starts with its settings", async () => {
  for (const [key, value] of Object.entries(SETTINGS)) {
    vi.stubEnv(key, value);
  }

  await expect(import("./api.ts")).resolves.toHaveProperty("handler");
});
