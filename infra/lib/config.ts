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
} as const;
