import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { eventFor, FAKE_TOKEN } from "../http/test-events.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { getMe } from "./me.ts";

const USER_INFO_URL = "https://auth.example.test/oauth2/userInfo";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("USER_INFO_URL", USER_INFO_URL);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("returns sub from the token and email from userInfo", async () => {
  fetchMock.mockResolvedValue(
    Response.json({
      sub: "other-sub",
      email: "kid@example.test",
      email_verified: "true",
    }),
  );

  await expect(getMe(eventFor("GET /api/me"))).resolves.toEqual({
    sub: "sub-123",
    email: "kid@example.test",
    emailVerified: true,
  });
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe(USER_INFO_URL);
  expect(init?.headers).toEqual({ authorization: FAKE_TOKEN });
});

test.each([
  ["false", false],
  [false, false],
  [true, true],
  [undefined, false],
])("reads email_verified %j as %j", async (raw, expected) => {
  fetchMock.mockResolvedValue(
    Response.json({ email: "kid@example.test", email_verified: raw }),
  );

  const me = await getMe(eventFor("GET /api/me"));

  expect(me.emailVerified).toBe(expected);
});

test("answers unauthenticated when userInfo refuses the token", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

  await expect(getMe(eventFor("GET /api/me"))).rejects.toMatchObject({
    kind: "unauthenticated",
  });
});

test("answers unauthenticated without calling userInfo when no token is sent", async () => {
  await expect(
    getMe(eventFor("GET /api/me", { headers: {} })),
  ).rejects.toBeInstanceOf(DomainError);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  ["a server error", () => new Response(null, { status: 502 })],
  ["a body that is not JSON", () => new Response("<html>")],
  ["no email", () => Response.json({ sub: "x" })],
  ["an empty email", () => Response.json({ email: "" })],
  ["an email that is not text", () => Response.json({ email: 5 })],
  ["a body that is not an object", () => Response.json("text")],
])("fails with an unknown error on %s", async (_name, makeResponse) => {
  fetchMock.mockResolvedValue(makeResponse());

  const failure = await getMe(eventFor("GET /api/me")).catch(
    (error: unknown) => error,
  );

  expect(failure).toBeInstanceOf(Error);
  expect(failure).not.toBeInstanceOf(DomainError);
});

test("fails with an unknown error when the call cannot be made", async () => {
  fetchMock.mockRejectedValue(new TypeError("fetch failed"));

  await expect(getMe(eventFor("GET /api/me"))).rejects.not.toBeInstanceOf(
    DomainError,
  );
});

test("fails when the userInfo URL is not configured", async () => {
  vi.stubEnv("USER_INFO_URL", "");

  await expect(getMe(eventFor("GET /api/me"))).rejects.toThrow("USER_INFO_URL");
});
