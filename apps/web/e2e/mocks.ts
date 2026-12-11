import type { Page, Route } from "@playwright/test";

// A fake sign-in service and API, answered inside the browser. The app has no
// test sign-in of its own: it runs the same redirect and PKCE code as in AWS.
const AUTHORITY = "https://issuer.example.test/pool";
const EMAIL = "sam.sample@example.test";
const CORS = { "access-control-allow-origin": "*" };

export type Reply = [status: number, body?: unknown];

const base64 = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

function fakeIdToken(): string {
  const claims = { sub: "fake-subject", email: EMAIL, iss: AUTHORITY };
  return `${base64({ alg: "none" })}.${base64(claims)}.fake`;
}

async function mockSignIn(page: Page): Promise<void> {
  const json = (body: object) => (route: Route) =>
    route.fulfill({ json: body, headers: CORS });

  await page.route(
    "**/config.json",
    json({ authority: AUTHORITY, clientId: "fake-client-id" }),
  );
  await page.route(
    `${AUTHORITY}/.well-known/openid-configuration`,
    json({
      issuer: AUTHORITY,
      authorization_endpoint: `${AUTHORITY}/authorize`,
      token_endpoint: `${AUTHORITY}/token`,
    }),
  );
  // Sends the browser straight back, as if the person chose an account.
  await page.route(`${AUTHORITY}/authorize?**`, (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const back = new URL(asked.get("redirect_uri")!);
    back.searchParams.set("code", "fake-code");
    back.searchParams.set("state", asked.get("state")!);
    return route.fulfill({
      contentType: "text/html",
      body: `<script>location.replace(${JSON.stringify(back.href)})</script>`,
    });
  });
  await page.route(
    `${AUTHORITY}/token`,
    json({
      access_token: "fake-access-token",
      id_token: fakeIdToken(),
      token_type: "Bearer",
      expires_in: 3600,
    }),
  );
}

// `replies` replaces an answer by "METHOD /path"; null never answers.
export async function mockApp(
  page: Page,
  replies: Record<string, Reply | null> = {},
): Promise<void> {
  const workspaces: { id: string; name: string; role: string }[] = [];

  function answer(key: string, body: string | null, origin: string): Reply {
    if (key === "GET /api/workspaces") return [200, { items: workspaces }];
    if (key === "POST /api/workspaces") {
      const { name } = JSON.parse(body!) as { name: string };
      workspaces.push({ id: "ws-1", name, role: "owner" });
      return [201, { id: "ws-1" }];
    }
    if (key === "GET /api/workspaces/ws-1") {
      return [200, { id: "ws-1", name: "Robot Club", role: "owner" }];
    }
    if (key === "GET /api/workspaces/ws-1/members") {
      return [
        200,
        { items: [{ sub: "fake-subject", email: EMAIL, role: "owner" }] },
      ];
    }
    if (key === "POST /api/workspaces/ws-1/invites") {
      const link = `${origin}/invite#token=fake-invite-token`;
      return [201, { id: "invite-1", link }];
    }
    return key === "POST /api/invites/accept" ? [204] : [404];
  }

  await mockSignIn(page);
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      const request = route.request();
      const { pathname, origin } = new URL(request.url());
      const key = `${request.method()} ${pathname}`;
      if (replies[key] === null) return;
      const [status, json] =
        replies[key] ?? answer(key, request.postData(), origin);
      return route.fulfill(
        json === undefined ? { status } : { status, json: json as object },
      );
    },
  );
}
