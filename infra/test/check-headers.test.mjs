import { expect, test } from "vitest";
import { checkHeaders } from "../scripts/check-headers.mjs";

const URL = "https://app.example.test";
const GOOD = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

const fakeFetch = (headers, status) => async (url) => {
  expect(url).toBe(URL);
  return new globalThis.Response(null, { status, headers });
};

test("passes when the app page sends every security header", async () => {
  const result = await checkHeaders(fakeFetch(GOOD, 200), URL);

  expect(result).toEqual({
    isHealthy: true,
    summary: `${URL}: status 200, wrong or missing headers: none`,
  });
});

test.each(Object.keys(GOOD))("fails without %s", async (name) => {
  const headers = { ...GOOD };
  delete headers[name];

  const result = await checkHeaders(fakeFetch(headers, 200), URL);

  expect(result.isHealthy).toBe(false);
  expect(result.summary).toContain(name);
});

test("fails when the policy lets another site frame the app", async () => {
  const headers = { ...GOOD, "content-security-policy": "default-src 'self'" };

  const result = await checkHeaders(fakeFetch(headers, 200), URL);

  expect(result.isHealthy).toBe(false);
});

test("fails when the page does not load", async () => {
  const result = await checkHeaders(fakeFetch(GOOD, 403), URL);

  expect(result.isHealthy).toBe(false);
});
