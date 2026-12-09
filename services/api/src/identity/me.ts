import type { ApiEvent } from "../http/http-handler.ts";
import { DomainError } from "../shared/domain/errors.ts";

const USER_INFO_TIMEOUT_MS = 3000;

export interface Me {
  sub: string;
  email: string;
  emailVerified: boolean;
}

// The access token has no email claim, and GetUser would need an admin scope
// the web client does not have. The userInfo endpoint needs only openid.
export async function getMe(event: ApiEvent): Promise<Me> {
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  const authorization = event.headers["authorization"];
  if (typeof sub !== "string" || !authorization) {
    throw new DomainError("unauthenticated");
  }
  const url = process.env["USER_INFO_URL"];
  if (!url) throw new Error("USER_INFO_URL is not set");

  const response = await fetch(url, {
    headers: { authorization },
    signal: AbortSignal.timeout(USER_INFO_TIMEOUT_MS),
  });
  // Revoked or signed out after the gateway checked the token.
  if (response.status === 401) throw new DomainError("unauthenticated");
  if (!response.ok) throw new Error(`userInfo answered ${response.status}`);

  return { sub, ...parseUserInfo(await response.json()) };
}

function parseUserInfo(body: unknown): Omit<Me, "sub"> {
  if (typeof body !== "object" || body === null) {
    throw new Error("userInfo gave no object");
  }
  const { email, email_verified: verified } = body as Record<string, unknown>;
  if (typeof email !== "string" || email === "") {
    throw new Error("userInfo gave no email");
  }
  // Cognito sends the flag as the string "true" or "false".
  return { email, emailVerified: verified === true || verified === "true" };
}
