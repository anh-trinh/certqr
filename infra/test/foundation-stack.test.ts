import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, test } from "vitest";
import { createApp } from "../lib/app.ts";
import { FoundationStack, readBudgetEmail } from "../lib/foundation-stack.ts";

const budgetEmail = "alerts@example.test";
const template = Template.fromStack(
  new FoundationStack(createApp(), "CertqrFoundation", { budgetEmail }),
);

function only(type: string) {
  const found = Object.entries(template.findResources(type));
  expect(found).toHaveLength(1);
  const [logicalId, resource] = found[0]!;
  return { logicalId, properties: resource.Properties };
}

describe("GitHub deploy role", () => {
  test("trusts only the dev and prod environments of this repository", () => {
    const provider = only("AWS::IAM::OIDCProvider");
    const role = only("AWS::IAM::Role");

    expect(provider.properties.Url).toBe(
      "https://token.actions.githubusercontent.com",
    );
    expect(provider.properties.ClientIdList).toEqual(["sts.amazonaws.com"]);
    expect(role.properties.RoleName).toBe("certqr-github-deploy");
    expect(role.properties.AssumeRolePolicyDocument).toEqual({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "sts:AssumeRoleWithWebIdentity",
          Principal: { Federated: { Ref: provider.logicalId } },
          Condition: {
            StringEquals: {
              "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
              "token.actions.githubusercontent.com:sub": [
                "repo:anh-trinh@13479665/certqr@1485398900:environment:dev",
                "repo:anh-trinh@13479665/certqr@1485398900:environment:prod",
              ],
            },
          },
        },
      ],
    });
  });

  test("may only assume CDK roles, describe dev tables and publish dev web", () => {
    const webBucket = "arn:aws:s3:::certqr-dev-web-778355769242";
    const role = only("AWS::IAM::Role");

    expect(role.properties.ManagedPolicyArns).toBeUndefined();
    expect(role.properties.Policies).toBeUndefined();
    template.resourceCountIs("AWS::IAM::ManagedPolicy", 0);
    expect(
      only("AWS::IAM::Policy").properties.PolicyDocument.Statement,
    ).toEqual([
      {
        Effect: "Allow",
        Action: "sts:AssumeRole",
        Resource:
          "arn:aws:iam::778355769242:role/cdk-hnb659fds-*-778355769242-ap-southeast-2",
      },
      {
        Effect: "Allow",
        Action: [
          "dynamodb:DescribeContinuousBackups",
          "dynamodb:DescribeTable",
        ],
        Resource:
          "arn:aws:dynamodb:ap-southeast-2:778355769242:table/certqr-dev-*",
      },
      { Effect: "Allow", Action: "s3:ListBucket", Resource: webBucket },
      { Effect: "Allow", Action: "s3:PutObject", Resource: `${webBucket}/*` },
      {
        Effect: "Allow",
        Action: "cloudfront:CreateInvalidation",
        Resource: "arn:aws:cloudfront::778355769242:distribution/*",
        Condition: {
          StringEquals: {
            "aws:ResourceTag/project": "certqr",
            "aws:ResourceTag/environment": "dev",
          },
        },
      },
    ]);
  });
});

describe("cost alerts", () => {
  const email = [{ SubscriptionType: "EMAIL", Address: budgetEmail }];
  const alert = (type: string, threshold: number) => ({
    Notification: {
      NotificationType: type,
      Threshold: threshold,
      ComparisonOperator: "GREATER_THAN",
      ThresholdType: "PERCENTAGE",
    },
    Subscribers: email,
  });

  test("emails at 50% and 100% actual and 100% forecast of 10 USD a month", () => {
    const budget = only("AWS::Budgets::Budget").properties;

    expect(budget.Budget).toEqual({
      BudgetType: "COST",
      TimeUnit: "MONTHLY",
      BudgetLimit: { Amount: 10, Unit: "USD" },
      CostTypes: { IncludeCredit: false, IncludeRefund: false },
    });
    expect(budget.NotificationsWithSubscribers).toEqual([
      alert("ACTUAL", 50),
      alert("ACTUAL", 100),
      alert("FORECASTED", 100),
    ]);
  });

  test("emails a daily summary of per-service anomalies of 1 USD or more", () => {
    const monitor = only("AWS::CE::AnomalyMonitor");
    const subscription = only("AWS::CE::AnomalySubscription").properties;

    expect(monitor.properties).toMatchObject({
      MonitorType: "DIMENSIONAL",
      MonitorDimension: "SERVICE",
    });
    expect(subscription).toMatchObject({
      Frequency: "DAILY",
      MonitorArnList: [{ "Fn::GetAtt": [monitor.logicalId, "MonitorArn"] }],
      Subscribers: [{ Type: "EMAIL", Address: budgetEmail }],
    });
    expect(JSON.parse(subscription.ThresholdExpression)).toEqual({
      Dimensions: {
        Key: "ANOMALY_TOTAL_IMPACT_ABSOLUTE",
        MatchOptions: ["GREATER_THAN_OR_EQUAL"],
        Values: ["1"],
      },
    });
  });
});

test.each([
  ["AWS::IAM::Role", "Tags"],
  ["AWS::IAM::OIDCProvider", "Tags"],
  ["AWS::Budgets::Budget", "ResourceTags"],
  ["AWS::CE::AnomalyMonitor", "ResourceTags"],
  ["AWS::CE::AnomalySubscription", "ResourceTags"],
])("tags %s with the app defaults", (type, property) => {
  expect(only(type).properties[property]).toEqual([
    { Key: "environment", Value: "shared" },
    { Key: "owner", Value: "anh-trinh" },
    { Key: "project", Value: "certqr" },
  ]);
});

describe("BUDGET_EMAIL", () => {
  test.each([undefined, "", "  ", "not-an-email"])(
    "stops synth when it is %j",
    (value) => {
      expect(() => readBudgetEmail({ BUDGET_EMAIL: value })).toThrow(
        "BUDGET_EMAIL",
      );
    },
  );

  test("is read without surrounding spaces", () => {
    expect(readBudgetEmail({ BUDGET_EMAIL: ` ${budgetEmail} ` })).toBe(
      budgetEmail,
    );
  });
});
