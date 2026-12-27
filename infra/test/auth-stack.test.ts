import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, test } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import {
  config,
  DEPLOY_ENVIRONMENTS,
  type DeployEnvironment,
} from "../lib/config.ts";

// A new stage bundles the API function, about 1 s idle and over 4 s with the
// whole suite running, too close to the 5 s default for a test that builds one.
const TIMEOUT_MS = 30_000;

function templateFor(environment: DeployEnvironment) {
  const stage = new AppStage(createApp(), "Probe", { environment });
  return Template.fromStack(stage.auth);
}

function only(template: Template, type: string) {
  const found = Object.values(template.findResources(type));
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe.each(DEPLOY_ENVIRONMENTS)("%s staff sign-in", (environment) => {
  const template = templateFor(environment);
  const settings = config.auth[environment];
  const propertiesOf = (type: string) => only(template, type).Properties;

  test("turns self sign-up off and uses the email as the username", () => {
    const pool = propertiesOf("AWS::Cognito::UserPool");

    expect(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly).toBe(true);
    expect(pool.UsernameAttributes).toEqual(["email"]);
    expect(pool.UserPoolTier).toBe("ESSENTIALS");
  });

  // Cognito fixes this at creation; changing it later replaces the pool.
  test("treats one email in two letter cases as one user", () => {
    const pool = propertiesOf("AWS::Cognito::UserPool");

    expect(pool.UsernameConfiguration).toEqual({ CaseSensitive: false });
  });

  test("takes the email and its verified flag from Google", () => {
    const google = propertiesOf("AWS::Cognito::UserPoolIdentityProvider");

    expect(google.ProviderType).toBe("Google");
    expect(google.ProviderDetails.client_id).toBe(settings.googleClientId);
    expect(google.ProviderDetails.authorize_scopes).toBe(
      "openid email profile",
    );
    expect(google.AttributeMapping).toEqual({
      email: "email",
      email_verified: "email_verified",
    });
  });

  test("refers to the Google secret without holding it", () => {
    const google = propertiesOf("AWS::Cognito::UserPoolIdentityProvider");

    expect(google.ProviderDetails.client_secret).toBe(
      `{{resolve:secretsmanager:/certqr/${environment}/google-client-secret:SecretString:::}}`,
    );
    // The prefix of every Google OAuth client secret.
    expect(JSON.stringify(template.toJSON())).not.toContain("GOCSPX-");
  });

  test("gives the browser a client with no secret and the code grant only", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");

    expect(client.GenerateSecret).toBe(false);
    expect(client.AllowedOAuthFlows).toEqual(["code"]);
    expect([...client.AllowedOAuthScopes].sort()).toEqual([
      "email",
      "openid",
      "profile",
    ]);
  });

  // A password sign-in in production would bypass Google and its checks.
  test("accepts pool users on dev only, for the synthetic accounts", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");

    expect(client.SupportedIdentityProviders).toEqual(
      environment === "prod" ? ["Google"] : ["Google", "COGNITO"],
    );
  });

  test("returns the browser only to the configured URL and the web app", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");
    const urls = [
      settings.appUrl,
      // The distribution's domain, imported from the edge stack.
      {
        "Fn::Join": [
          "",
          ["https://", { "Fn::ImportValue": expect.any(String) }],
        ],
      },
    ];

    expect(client.CallbackURLs).toEqual(urls);
    expect(client.LogoutURLs).toEqual(urls);
  });

  // Left unset, Cognito also allows password and custom sign-in through its API.
  // Refresh goes through the token endpoint, which needs no flow listed here.
  test("allows no sign-in through the API", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");

    expect(client.ExplicitAuthFlows).toEqual([]);
  });

  test("replaces the refresh token each time it is used", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");

    expect(client.RefreshTokenRotation).toEqual({
      Feature: "ENABLED",
      RetryGracePeriodSeconds: 10,
    });
  });

  test("ends a browser session's refresh token after one day", () => {
    const client = propertiesOf("AWS::Cognito::UserPoolClient");

    expect(client.RefreshTokenValidity).toBe(24 * 60);
    expect(client.TokenValidityUnits).toEqual({ RefreshToken: "minutes" });
  });

  test("serves managed login on its own domain prefix", () => {
    const domain = propertiesOf("AWS::Cognito::UserPoolDomain");
    const branding = propertiesOf("AWS::Cognito::ManagedLoginBranding");

    expect(domain.Domain).toBe(settings.domainPrefix);
    expect(domain.ManagedLoginVersion).toBe(2);
    expect(branding.UseCognitoProvidedValues).toBe(true);
  });

  test("publishes the pool, the client and the issuer", () => {
    const [poolId] = Object.keys(
      template.findResources("AWS::Cognito::UserPool"),
    );
    const [clientId] = Object.keys(
      template.findResources("AWS::Cognito::UserPoolClient"),
    );
    const outputs = template.findOutputs("*");

    expect(outputs.UserPoolId?.Value).toEqual({ Ref: poolId });
    expect(outputs.UserPoolClientId?.Value).toEqual({ Ref: clientId });
    expect(outputs.IssuerUrl?.Value).toEqual({
      "Fn::Join": [
        "",
        ["https://cognito-idp.ap-southeast-2.amazonaws.com/", { Ref: poolId }],
      ],
    });
  });
});

test.each([
  ["dev", "INACTIVE", "Delete"],
  ["prod", "ACTIVE", "Retain"],
] as const)(
  "the %s user pool has deletion protection %s and removal policy %s",
  (environment, protection, policy) => {
    const pool = only(templateFor(environment), "AWS::Cognito::UserPool");

    expect(pool.Properties.DeletionProtection).toBe(protection);
    expect(pool.DeletionPolicy).toBe(policy);
    expect(pool.UpdateReplacePolicy).toBe(policy);
  },
  TIMEOUT_MS,
);
