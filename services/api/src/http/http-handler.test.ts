import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DomainError, type DomainErrorKind } from "../shared/domain/errors.ts";
import { httpHandler, NoContent } from "./http-handler.ts";
import { createLogger } from "./logger.ts";
import { eventFor, fakeContext, FAKE_BODY, FAKE_TOKEN } from "./test-events.ts";

const SECRET_MESSAGE = "db password=hunter2 at C:\\secret\\path.ts";

let lines: string[];

beforeEach(() => {
  // Dev mode makes the logger write through the global console.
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

function run(route: () => Promise<unknown>) {
  const ticks = [100, 125];
  const handler = httpHandler(route, createLogger(), () => ticks.shift() ?? 0);
  return handler(eventFor("GET /api/thing"), fakeContext);
}

function parsed(result: Awaited<ReturnType<typeof run>>) {
  if (typeof result === "string" || result === undefined) {
    throw new Error("expected a structured result");
  }
  return {
    status: result.statusCode,
    headers: result.headers,
    body: JSON.parse(result.body ?? "null") as unknown,
  };
}

test("answers 204 with no body for NoContent", async () => {
  const result = await run(() => Promise.resolve(new NoContent()));

  expect(result).toEqual({
    statusCode: 204,
    headers: { "cache-control": "no-store" },
  });
});

describe("error mapping", () => {
  test.each<[DomainErrorKind, number, string]>([
    ["invalid", 400, "invalid_input"],
    ["unauthenticated", 401, "unauthenticated"],
    ["forbidden", 403, "forbidden"],
    ["not-found", 404, "not_found"],
    ["conflict", 409, "conflict"],
    ["too-large", 413, "too_large"],
  ])("maps %s to %i", async (kind, status, code) => {
    const { body, status: actual } = parsed(
      await run(() => Promise.reject(new DomainError(kind, SECRET_MESSAGE))),
    );

    expect(actual).toBe(status);
    expect(body).toEqual({
      error: {
        code,
        message: expect.any(String) as string,
        correlationId: "req-abc",
      },
    });
    expect(JSON.stringify(body)).not.toContain("hunter2");
  });

  test("answers 500 with no detail for an unknown error", async () => {
    const error = new TypeError(SECRET_MESSAGE);
    const { body, status } = parsed(await run(() => Promise.reject(error)));

    expect(status).toBe(500);
    expect(body).toEqual({
      error: {
        code: "internal_error",
        message: "Something went wrong.",
        correlationId: "req-abc",
      },
    });
    const everything = JSON.stringify(body) + lines.join("\n");
    expect(everything).not.toContain("hunter2");
    expect(everything).not.toContain("secret");
    expect(everything).not.toContain(error.stack ?? "no stack");
  });

  test("answers 500 when something other than an Error is thrown", async () => {
    const { status } = parsed(await run(() => Promise.reject(SECRET_MESSAGE)));

    expect(status).toBe(500);
    expect(lines.join("\n")).not.toContain("hunter2");
  });
});

describe("success", () => {
  test("returns the route result as JSON that is never cached", async () => {
    const { body, headers, status } = parsed(
      await run(() => Promise.resolve({ ok: true })),
    );

    expect(status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(headers).toMatchObject({
      "content-type": "application/json",
      "cache-control": "no-store",
    });
  });
});

describe("request log", () => {
  test("writes one line with the route, status, latency, correlation ID and sub", async () => {
    await run(() => Promise.resolve({ ok: true }));

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      route: "GET /api/thing",
      status: 200,
      latencyMs: 25,
      correlationId: "req-abc",
      sub: "sub-123",
    });
  });

  test("holds no token and no request body", async () => {
    await run(() => Promise.resolve({ ok: true }));
    await run(() => Promise.reject(new DomainError("forbidden")));

    const text = lines.join("\n");
    expect(text).not.toContain(FAKE_TOKEN);
    expect(text).not.toContain("eyJfake");
    expect(text).not.toContain(FAKE_BODY);
    expect(text).not.toContain("Zed");
  });

  test("still answers and logs when the event has no authorizer", async () => {
    const event = eventFor("GET /api/thing");
    const unguarded = {
      ...event,
      requestContext: { ...event.requestContext, authorizer: undefined },
    } as unknown as typeof event;
    const handler = httpHandler(
      () => Promise.resolve({ ok: true }),
      createLogger(),
    );

    const result = await handler(unguarded, fakeContext);

    expect(result).toMatchObject({ statusCode: 200 });
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      status: 200,
      correlationId: "req-abc",
    });
    expect(JSON.parse(lines[0] ?? "")).not.toHaveProperty("sub");
  });

  test("names only the class of an unknown error", async () => {
    await run(() => Promise.reject(new RangeError(SECRET_MESSAGE)));

    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      status: 500,
      errorName: "RangeError",
    });
  });
});
