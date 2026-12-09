import {
  Stack,
  aws_budgets as budgets,
  aws_ce as ce,
  aws_iam as iam,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { config, DEPLOY_ENVIRONMENTS, webBucketName } from "./config.ts";

const GITHUB_ISSUER = "token.actions.githubusercontent.com";
const MONTHLY_BUDGET_USD = 10;
const ANOMALY_THRESHOLD_USD = 1;
const BUDGET_ALERTS = [
  ["ACTUAL", 50],
  ["ACTUAL", 100],
  ["FORECASTED", 100],
] as const;

export interface FoundationStackProps {
  budgetEmail: string;
}

export function readBudgetEmail(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const email = env["BUDGET_EMAIL"]?.trim() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Set BUDGET_EMAIL to the address that gets cost alerts.");
  }
  return email;
}

export class FoundationStack extends Stack {
  constructor(scope: Construct, id: string, props: FoundationStackProps) {
    super(scope, id, {
      env: { account: config.account, region: config.region },
    });
    addBudget(this, props.budgetEmail);
    addAnomalyAlerts(this, props.budgetEmail);
    addGithubDeployRole(this);
  }
}

function addBudget(scope: Construct, email: string): void {
  // No budgetName: changing a subscriber replaces the budget, and CloudFormation
  // cannot replace a resource that has a fixed name.
  new budgets.CfnBudget(scope, "MonthlyBudget", {
    budget: {
      budgetType: "COST",
      timeUnit: "MONTHLY",
      budgetLimit: { amount: MONTHLY_BUDGET_USD, unit: "USD" },
      // Both default to true, which hides spend that credits are paying for.
      costTypes: { includeCredit: false, includeRefund: false },
    },
    notificationsWithSubscribers: BUDGET_ALERTS.map(
      ([notificationType, threshold]) => ({
        notification: {
          notificationType,
          threshold,
          comparisonOperator: "GREATER_THAN",
          thresholdType: "PERCENTAGE",
        },
        subscribers: [{ subscriptionType: "EMAIL", address: email }],
      }),
    ),
  });
}

function addAnomalyAlerts(scope: Construct, email: string): void {
  const monitor = new ce.CfnAnomalyMonitor(scope, "ServiceMonitor", {
    monitorName: "certqr-services",
    monitorType: "DIMENSIONAL",
    monitorDimension: "SERVICE",
  });
  new ce.CfnAnomalySubscription(scope, "AnomalySubscription", {
    subscriptionName: "certqr-anomalies-daily",
    frequency: "DAILY",
    monitorArnList: [monitor.attrMonitorArn],
    subscribers: [{ type: "EMAIL", address: email }],
    thresholdExpression: JSON.stringify({
      Dimensions: {
        Key: "ANOMALY_TOTAL_IMPACT_ABSOLUTE",
        MatchOptions: ["GREATER_THAN_OR_EQUAL"],
        Values: [String(ANOMALY_THRESHOLD_USD)],
      },
    }),
  });
}

// Immutable IDs only: a reused owner or repository name cannot match.
function githubSubjects(): string[] {
  const { owner, ownerId, repo, repoId } = config.github;
  return DEPLOY_ENVIRONMENTS.map(
    (environment) =>
      `repo:${owner}@${ownerId}/${repo}@${repoId}:environment:${environment}`,
  );
}

function addGithubDeployRole(scope: Construct): void {
  const provider = new iam.OidcProviderNative(scope, "GithubOidcProvider", {
    url: `https://${GITHUB_ISSUER}`,
    clientIds: ["sts.amazonaws.com"],
  });
  const role = new iam.Role(scope, "GithubDeployRole", {
    roleName: "certqr-github-deploy",
    assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
      StringEquals: {
        [`${GITHUB_ISSUER}:aud`]: "sts.amazonaws.com",
        [`${GITHUB_ISSUER}:sub`]: githubSubjects(),
      },
    }),
  });
  const bootstrapRoles = `cdk-hnb659fds-*-${config.account}-${config.region}`;
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["sts:AssumeRole"],
      resources: [`arn:aws:iam::${config.account}:role/${bootstrapRoles}`],
    }),
  );
  // Read-only, for the smoke test that runs after a dev deploy.
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["dynamodb:DescribeContinuousBackups", "dynamodb:DescribeTable"],
      resources: [
        `arn:aws:dynamodb:${config.region}:${config.account}:table/certqr-dev-*`,
      ],
    }),
  );
  addDevWebPublishing(role);
}

// The dev workflow uploads the web app after cdk deploy.
function addDevWebPublishing(role: iam.Role): void {
  const bucket = `arn:aws:s3:::${webBucketName("dev")}`;
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["s3:ListBucket"],
      resources: [bucket],
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["s3:PutObject"],
      resources: [`${bucket}/*`],
    }),
  );
  // The distribution ID is unknown here, so the default tags select it.
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["cloudfront:CreateInvalidation"],
      resources: [`arn:aws:cloudfront::${config.account}:distribution/*`],
      conditions: {
        StringEquals: {
          "aws:ResourceTag/project": "certqr",
          "aws:ResourceTag/environment": "dev",
        },
      },
    }),
  );
}
