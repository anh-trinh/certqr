import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createLogger } from "./logger.ts";

let lines: string[];

beforeEach(() => {
  vi.stubEnv("POWERTOOLS_DEV", "true");
  lines = [];
  vi.spyOn(console, "info").mockImplementation((line: string) => {
    lines.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("redacts listed keys at any depth, whatever their case", () => {
  createLogger().info("probe", {
    Authorization: "Bearer eyJfake",
    nested: { email: "kid@example.test", givenName: "Zed", body: "raw" },
    refresh_token: "r-fake",
    link: "https://app.example.test/invite#token=t-fake",
    safe: "visible",
  });

  const text = lines.join("\n");
  for (const secret of [
    "eyJfake",
    "kid@example",
    "Zed",
    "raw",
    "r-fake",
    "t-fake",
  ]) {
    expect(text).not.toContain(secret);
  }
  expect(JSON.parse(text)).toMatchObject({
    Authorization: "[redacted]",
    nested: {
      email: "[redacted]",
      givenName: "[redacted]",
      body: "[redacted]",
    },
    refresh_token: "[redacted]",
    link: "[redacted]",
    safe: "visible",
  });
});

test("keeps the keys the logger itself writes", () => {
  createLogger().info("probe");

  expect(JSON.parse(lines.join("\n"))).toMatchObject({
    level: "INFO",
    message: "probe",
  });
});
