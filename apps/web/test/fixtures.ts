import {
  User,
  UserManager,
  type INavigator,
  type UserManagerSettings,
} from "oidc-client-ts";
import { userManagerSettings } from "../src/auth/user-manager.ts";

export const ORIGIN = "https://app.example.test";
export const CONFIG = {
  authority: "https://issuer.example.test/pool",
  clientId: "fake-client-id",
};

export const METADATA = {
  issuer: CONFIG.authority,
  authorization_endpoint: "https://login.example.test/oauth2/authorize",
  token_endpoint: "https://login.example.test/oauth2/token",
};

export function testManager(
  overrides: Partial<UserManagerSettings> = {},
  navigator?: INavigator,
): UserManager {
  const settings = {
    ...userManagerSettings(CONFIG, ORIGIN),
    metadata: METADATA,
    automaticSilentRenew: false,
    ...overrides,
  };
  return new UserManager(settings, navigator);
}

export function fakeUser(expiresInSeconds = 3600): User {
  return new User({
    access_token: "fake-access-token",
    refresh_token: "fake-refresh-token",
    token_type: "Bearer",
    profile: {
      sub: "fake-subject",
      email: "sam.sample@example.test",
      iss: CONFIG.authority,
      aud: CONFIG.clientId,
      exp: 0,
      iat: 0,
    },
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
  });
}
