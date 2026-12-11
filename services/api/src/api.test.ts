import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test.each(["TABLE_NAME", "APP_URL"])(
  "does not start without %s",
  async (name) => {
    vi.stubEnv("TABLE_NAME", "certqr-test-main");
    vi.stubEnv("APP_URL", "https://app.example.test");
    vi.stubEnv(name, "");

    await expect(import("./api.ts")).rejects.toThrow(name);
  },
);

test("starts with its settings", async () => {
  vi.stubEnv("TABLE_NAME", "certqr-test-main");
  vi.stubEnv("APP_URL", "https://app.example.test");

  await expect(import("./api.ts")).resolves.toHaveProperty("handler");
});
