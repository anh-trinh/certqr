import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  SecretValue,
  Stack,
  aws_cognito as cognito,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { config, type DeployEnvironment } from "./config.ts";

export interface AuthStackProps {
  environment: DeployEnvironment;
  webUrl: string;
}

export class AuthStack extends Stack {
  readonly issuerUrl: string;
  readonly clientId: string;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id);
    const { environment } = props;
    const isProd = environment === "prod";
    const settings = config.auth[environment];
    const appUrls = [settings.appUrl, props.webUrl];

    const pool = new cognito.UserPool(this, "StaffPool", {
      userPoolName: `certqr-${environment}-staff`,
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      // Fixed at creation, and CDK defaults to case-sensitive.
      signInCaseSensitive: false,
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    const google = new cognito.UserPoolIdentityProviderGoogle(this, "Google", {
      userPool: pool,
      clientId: settings.googleClientId,
      // The operator creates the secret; only the reference reaches the template.
      clientSecretValue: SecretValue.secretsManager(
        `/certqr/${environment}/google-client-secret`,
      ),
      scopes: ["openid", "email", "profile"],
      attributeMapping: {
        email: cognito.ProviderAttribute.GOOGLE_EMAIL,
        emailVerified: cognito.ProviderAttribute.GOOGLE_EMAIL_VERIFIED,
      },
    });

    const client = pool.addClient("WebClient", {
      generateSecret: false,
      // Naming one flow as off lists none; {} keeps the defaults.
      authFlows: { userSrp: false },
      // A browser holds this token, so a stolen one must not last 30 days.
      refreshTokenValidity: Duration.days(1),
      // RFC 9700: a public client rotates. The grace period covers a retry.
      refreshTokenRotationGracePeriod: Duration.seconds(10),
      oAuth: {
        // Naming the flows matters: the CDK default also enables implicit.
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
        ],
        callbackUrls: appUrls,
        logoutUrls: appUrls,
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.GOOGLE,
        // Synthetic accounts for the acceptance tests, never in production.
        ...(isProd ? [] : [cognito.UserPoolClientIdentityProvider.COGNITO]),
      ],
    });
    // Cognito rejects a client that names a provider it does not have yet.
    client.node.addDependency(google);

    pool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: settings.domainPrefix },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });
    // Without a branding style, managed login serves no page for the client.
    new cognito.CfnManagedLoginBranding(this, "LoginBranding", {
      userPoolId: pool.userPoolId,
      clientId: client.userPoolClientId,
      useCognitoProvidedValues: true,
    });

    this.issuerUrl = `https://cognito-idp.${this.region}.amazonaws.com/${pool.userPoolId}`;
    this.clientId = client.userPoolClientId;

    new CfnOutput(this, "UserPoolId", { value: pool.userPoolId });
    new CfnOutput(this, "UserPoolClientId", { value: this.clientId });
    new CfnOutput(this, "IssuerUrl", { value: this.issuerUrl });
  }
}
