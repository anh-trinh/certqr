import {
  InMemoryWebStorage,
  WebStorageStateStore,
  type UserManager,
  type UserManagerSettings,
} from "oidc-client-ts";
import type { AppConfig } from "../config.ts";

export function userManagerSettings(
  config: AppConfig,
  origin: string,
): UserManagerSettings {
  return {
    authority: config.authority,
    client_id: config.clientId,
    redirect_uri: origin,
    scope: "openid email profile",
    // Tokens: memory only. The library's default is sessionStorage.
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    // The PKCE verifier must survive the redirect; the default is localStorage.
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
  };
}

export async function completeSignIn(
  manager: UserManager,
  url: string,
): Promise<"none" | "signed-in" | "failed"> {
  if (!new URL(url).searchParams.has("state")) return "none";
  try {
    await manager.signinRedirectCallback(url);
    return "signed-in";
  } catch (error) {
    console.error("Sign-in response rejected", error);
    return "failed";
  }
}

export function signIn(manager: UserManager): Promise<void> {
  return manager.signinRedirect({
    // Signing out keeps the Google session, so ask which account to use.
    prompt: "select_account",
    extraQueryParams: { identity_provider: "Google" },
  });
}

export async function signOut(manager: UserManager): Promise<void> {
  const { client_id, redirect_uri } = manager.settings;
  // Cognito revokes refresh tokens only.
  await manager.revokeTokens(["refresh_token"]);
  // Forgetting the user first keeps the ID token out of the logout URL.
  await manager.removeUser();
  // Cognito's logout endpoint wants its own parameter names.
  await manager.signoutRedirect({
    extraQueryParams: { client_id, logout_uri: redirect_uri },
  });
}
