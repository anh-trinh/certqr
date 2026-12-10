import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test("does not start without a table name", async () => {
  vi.stubEnv("TABLE_NAME", "");

  await expect(import("./api.ts")).rejects.toThrow("TABLE_NAME");
});

test("starts with a table name", async () => {
  vi.stubEnv("TABLE_NAME", "certqr-test-main");

  await expect(import("./api.ts")).resolves.toHaveProperty("handler");
});
