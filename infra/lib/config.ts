export const DEPLOY_ENVIRONMENTS = ["dev", "prod"] as const;
export type DeployEnvironment = (typeof DEPLOY_ENVIRONMENTS)[number];

// The budget email is deliberately absent: it comes from BUDGET_EMAIL at synth.
export const config = {
  account: "778355769242",
  region: "ap-southeast-2",
  environment: "shared",
  owner: "anh-trinh",
  github: {
    owner: "anh-trinh",
    ownerId: "13479665",
    repo: "certqr",
    repoId: "1485398900",
  },
  // AWS's own prefix lists for the gateway endpoints in this region. Check with
  // `aws ec2 describe-managed-prefix-lists` before the first deploy.
  gatewayPrefixLists: {
    s3: "pl-6ca54005",
    dynamodb: "pl-62a5400b",
  },
  // Google client IDs are public; the matching secrets are in Secrets Manager.
  auth: {
    dev: {
      googleClientId:
        "600351773214-i2lhgckp4s40fgqg9kb06b8fpgrb7rr8.apps.googleusercontent.com",
      domainPrefix: "certqr-dev-7k2m",
      appUrl: "http://localhost:5173",
    },
    // Placeholders: only tests synthesise prod. Replace before its first deploy.
    prod: {
      googleClientId: "unset.apps.googleusercontent.com",
      domainPrefix: "certqr-prod-unset",
      appUrl: "https://certqr.example.invalid",
    },
  },
} as const;

// Fixed, so the deploy role's policy can name it before the bucket exists.
export function webBucketName(environment: DeployEnvironment): string {
  return `certqr-${environment}-web-${config.account}`;
}
