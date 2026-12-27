import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { readAccounts, type AccountName, type Accounts } from "./accounts.ts";

export { expect };

export interface Answer<T = unknown> {
  status: number;
  text: string;
  // Undefined when the body is empty or not JSON.
  body: T;
}

export type Call = <T = unknown>(
  method: string,
  path: string,
  data?: unknown,
) => Promise<Answer<T>>;

interface TestFixtures {
  // Opens the sign-in page if needed, then signs in as that user.
  signIn: (page: Page, name: AccountName) => Promise<void>;
  // A page in a browser session of its own, for a second person.
  newPage: () => Promise<Page>;
}

interface WorkerFixtures {
  accounts: Accounts;
  // Calls the API as that user, or with no token.
  as: (name: AccountName) => Promise<Call>;
  anonymous: Call;
}

// Scratch is never called from a test, and the managed login page must show its
// own form instead of going on to Google.
async function prepare(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => url.hostname === "scratch.mit.edu",
    (route) => route.abort(),
  );
  await context.route(
    (url) => url.pathname.endsWith("/oauth2/authorize"),
    (route) => {
      const url = new URL(route.request().url());
      url.searchParams.delete("identity_provider");
      url.searchParams.delete("prompt");
      return route.continue({ url: url.href });
    },
  );
}

async function signInAs(
  page: Page,
  { email, password }: Accounts[AccountName],
): Promise<void> {
  if (page.url() === "about:blank") await page.goto("/");
  await page.getByRole("button", { name: "Sign in with Google" }).click();

  const signedIn = page.getByRole("button", { name: "Sign out" });
  const username = page.locator('input[name="username"]:visible').first();
  const secret = page.locator('input[name="password"]:visible').first();
  await expect(username.or(signedIn).first()).toBeVisible();
  // The login page remembers a user who only lost the app's session.
  if (await username.isVisible()) {
    // WebKit: what is typed before the login page has loaded is lost.
    await page.waitForLoadState("networkidle");
    await username.fill(email);
    // The page may ask for the email first and the password after it.
    if (!(await secret.isVisible())) await username.press("Enter");
    await secret.fill(password);
    await secret.press("Enter");
  }
  await expect(signedIn).toBeVisible();
  await expect(page.locator(".account")).toHaveText(email);
}

function caller(baseURL: string, authorization?: string): Call {
  return async <T>(method: string, path: string, data?: unknown) => {
    const response = await fetch(`${baseURL}/api${path}`, {
      method,
      headers: {
        ...(authorization && { authorization }),
        ...(data !== undefined && { "content-type": "application/json" }),
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
    const text = await response.text();
    return { status: response.status, text, body: parsed(text) as T };
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The app keeps the token in memory, so read it from a request it sends.
async function tokenOf(
  browser: Browser,
  baseURL: string,
  account: Accounts[AccountName],
): Promise<string> {
  const context = await browser.newContext({ baseURL });
  try {
    await prepare(context);
    const page = await context.newPage();
    const [request] = await Promise.all([
      page.waitForRequest((sent) => sent.url().startsWith(`${baseURL}/api/`)),
      signInAs(page, account),
    ]);
    const token = await request.headerValue("authorization");
    if (!token) throw new Error("The app called the API without a token.");
    return token;
  } finally {
    await context.close();
  }
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  accounts: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(await readAccounts());
    },
    { scope: "worker" },
  ],
  as: [
    async ({ browser, accounts }, use, { project }) => {
      const baseURL = project.use.baseURL!;
      const calls = new Map<AccountName, Promise<Call>>();
      await use((name) => {
        const known = calls.get(name);
        if (known) return known;
        const call = tokenOf(browser, baseURL, accounts[name]).then((token) =>
          caller(baseURL, token),
        );
        calls.set(name, call);
        return call;
      });
    },
    { scope: "worker" },
  ],
  anonymous: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, { project }) => {
      await use(caller(project.use.baseURL!));
    },
    { scope: "worker" },
  ],
  context: async ({ context }, use) => {
    await prepare(context);
    await use(context);
  },
  signIn: async ({ accounts }, use) => {
    await use((page, name) => signInAs(page, accounts[name]));
  },
  newPage: async ({ browser, baseURL }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL: baseURL! });
      contexts.push(context);
      await prepare(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});
