import { expect, test } from "vitest";
import { jsonBody } from "./json-body.ts";
import { router } from "./router.ts";
import { eventFor } from "./test-events.ts";

test("calls the route registered for the route key", async () => {
  const thing = () => Promise.resolve("thing");
  const route = router({ "GET /api/thing": thing });

  await expect(route(eventFor("GET /api/thing"))).resolves.toBe("thing");
});

test("answers not-found for a route key it does not know", async () => {
  await expect(router({})(eventFor("GET /api/thing"))).rejects.toMatchObject({
    kind: "not-found",
  });
});

test("reads a JSON body, also when the gateway encodes it", () => {
  const plain = eventFor("POST /api/thing", { body: '{"a":1}' });
  const encoded = {
    ...plain,
    body: Buffer.from('{"a":1}').toString("base64"),
    isBase64Encoded: true,
  };

  expect(jsonBody(plain)).toEqual({ a: 1 });
  expect(jsonBody(encoded)).toEqual({ a: 1 });
});

test.each(["", "{", "name=x"])("refuses the body %j as invalid", (body) => {
  expect(() => jsonBody(eventFor("POST /api/thing", { body }))).toThrow(
    expect.objectContaining({ kind: "invalid" }) as Error,
  );
});
