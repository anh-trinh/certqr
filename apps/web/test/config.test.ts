import { describe, expect, test } from "vitest";
import { loadConfig } from "../src/config.ts";
import { CONFIG } from "./fixtures.ts";

const respond =
  (body: string, status = 200) =>
  async () =>
    new Response(body, { status });

describe("/config.json", () => {
  test("gives the issuer and the client ID", async () => {
    const config = await loadConfig(respond(JSON.stringify(CONFIG)));

    expect(config).toEqual(CONFIG);
  });

  test.each([
    ["a missing file", "", 404],
    // What CloudFront serves when the file was never uploaded.
    ["the app page", "<!doctype html>", 200],
    ["null", "null", 200],
    ["no client ID", JSON.stringify({ authority: CONFIG.authority }), 200],
    ["an empty client ID", JSON.stringify({ ...CONFIG, clientId: "" }), 200],
    [
      "an issuer without TLS",
      JSON.stringify({ ...CONFIG, authority: "http://issuer.example.test" }),
      200,
    ],
  ])("is rejected when it is %s", async (_label, body, status) => {
    await expect(loadConfig(respond(body, status))).rejects.toThrow(
      "config.json",
    );
  });
});
