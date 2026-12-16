import type { Page, Route } from "@playwright/test";

// A fake sign-in service and API, answered inside the browser. The app has no
// test sign-in of its own: it runs the same redirect and PKCE code as in AWS.
const AUTHORITY = "https://issuer.example.test/pool";
const EMAIL = "sam.sample@example.test";
const CORS = { "access-control-allow-origin": "*" };

// A page of the certificate's shape, to draw in the preview frame.
const LIBRARY_HTML =
  "<style>body{margin:0;display:grid;place-items:center;height:100vh;" +
  "background:#e6f0ea;color:#14213d;font:48px serif}</style>" +
  "<p>{{student_name}}</p>";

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

// The template page's calls: a library with one template, and a save and a
// preview that work.
function templateAnswer(key: string, origin: string): Reply | undefined {
  const preview =
    "POST /api/workspaces/ws-1/templates/tpl-1/versions/1/preview";
  const answers: Record<string, Reply> = {
    "GET /api/library": [
      200,
      { items: [{ id: "space", name: "Space explorer" }] },
    ],
    "GET /api/workspaces/ws-1/templates": [200, { items: [] }],
    "GET /api/library/space": [
      200,
      { id: "space", name: "Space explorer", html: LIBRARY_HTML, fields: [] },
    ],
    "POST /api/workspaces/ws-1/templates": [201, { id: "tpl-1", version: 1 }],
    [preview]: [200, { url: `${origin}/preview.png`, expiresInSeconds: 300 }],
  };
  return answers[key];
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
    const templated = templateAnswer(key, origin);
    if (templated) return templated;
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
