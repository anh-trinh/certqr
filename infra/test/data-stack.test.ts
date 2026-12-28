import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, test } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import { DEPLOY_ENVIRONMENTS, type DeployEnvironment } from "../lib/config.ts";

// A new stage bundles the API function, about 1 s idle and over 4 s with the
// whole suite running, too close to the 5 s default for a test that builds one.
const TIMEOUT_MS = 30_000;

function stageFor(environment: DeployEnvironment) {
  return new AppStage(createApp(), "Probe", { environment });
}

function tableOf(environment: DeployEnvironment) {
  const template = Template.fromStack(stageFor(environment).data);
  const found = Object.values(
    template.findResources("AWS::DynamoDB::GlobalTable"),
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe.each(DEPLOY_ENVIRONMENTS)("the %s table", (environment) => {
  const { Properties: properties } = tableOf(environment);
  const [replica] = properties.Replicas;

  test("is named after its environment", () => {
    expect(properties.TableName).toBe(`certqr-${environment}-main`);
  });

  test("has string keys PK and SK and the index GSI1", () => {
    expect(properties.AttributeDefinitions).toEqual(
      ["PK", "SK", "GSI1PK", "GSI1SK"].map((name) => ({
        AttributeName: name,
        AttributeType: "S",
      })),
    );
    expect(properties.KeySchema).toEqual([
      { AttributeName: "PK", KeyType: "HASH" },
      { AttributeName: "SK", KeyType: "RANGE" },
    ]);
    expect(properties.GlobalSecondaryIndexes).toEqual([
      {
        IndexName: "GSI1",
        KeySchema: [
          { AttributeName: "GSI1PK", KeyType: "HASH" },
          { AttributeName: "GSI1SK", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "ALL" },
      },
    ]);
  });

  test("bills on demand", () => {
    expect(properties.BillingMode).toBe("PAY_PER_REQUEST");
  });

  test("deletes items once their expiresAt has passed", () => {
    expect(properties.TimeToLiveSpecification).toEqual({
      AttributeName: "expiresAt",
      Enabled: true,
    });
  });

  test("keeps point-in-time recovery on", () => {
    expect(replica.PointInTimeRecoverySpecification).toEqual({
      PointInTimeRecoveryEnabled: true,
    });
  });

  // The app's own tags stop at a stage boundary.
  test("carries the default tags with its own environment", () => {
    expect(replica.Tags).toEqual([
      { Key: "environment", Value: environment },
      { Key: "owner", Value: "anh-trinh" },
      { Key: "project", Value: "certqr" },
    ]);
  });
});

test.each([
  ["dev", false, "Delete"],
  ["prod", true, "Retain"],
] as const)(
  "the %s table has deletion protection %s and removal policy %s",
  (environment, isProtected, policy) => {
    const table = tableOf(environment);

    expect(table.Properties.Replicas[0].DeletionProtectionEnabled).toBe(
      isProtected,
    );
    expect(table.DeletionPolicy).toBe(policy);
    expect(table.UpdateReplacePolicy).toBe(policy);
  },
  TIMEOUT_MS,
);

test(
  "deploys to the configured account and region",
  () => {
    const { data } = stageFor("dev");

    expect([data.account, data.region]).toEqual([
      "778355769242",
      "ap-southeast-2",
    ]);
  },
  TIMEOUT_MS,
);

describe.each(DEPLOY_ENVIRONMENTS)("the %s templates bucket", (environment) => {
  const template = Template.fromStack(stageFor(environment).data);

  test("is private, versioned and named after its environment", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      BucketName: `certqr-${environment}-templates-778355769242`,
      VersioningConfiguration: { Status: "Enabled" },
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  test("refuses requests without TLS", () => {
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    });
  });

  test("refuses to overwrite a workspace object", () => {
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Action: "s3:PutObject",
            Condition: { Null: { "s3:if-none-match": "true" } },
          }),
        ]),
      },
    });
  });

  test("refuses to delete a workspace object", () => {
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Action: ["s3:DeleteObject", "s3:DeleteObjectVersion"],
          }),
        ]),
      },
    });
  });

  test("receives the library templates under library/", () => {
    template.hasResourceProperties("Custom::CDKBucketDeployment", {
      DestinationBucketKeyPrefix: "library/",
    });
  });

  test("keeps the copy function logs for 30 days", () => {
    template.hasResourceProperties("AWS::Logs::LogGroup", {
      RetentionInDays: 30,
    });
  });

  test("is kept in prod only", () => {
    template.hasResource("AWS::S3::Bucket", {
      DeletionPolicy: environment === "prod" ? "Retain" : "Delete",
    });
  });
});

describe.each([
  ["dev", "Delete"],
  ["prod", "Retain"],
] as const)("the %s files bucket", (environment, policy) => {
  const template = Template.fromStack(stageFor(environment).data);
  const name = `certqr-${environment}-files-778355769242`;

  // It holds children's names, so a removed file must not linger.
  test("is private, drops old versions, delete markers and generated files", () => {
    template.hasResource("AWS::S3::Bucket", {
      DeletionPolicy: policy,
      Properties: Match.objectLike({
        BucketName: name,
        VersioningConfiguration: { Status: "Enabled" },
        LifecycleConfiguration: {
          Rules: [
            Match.objectLike({
              NoncurrentVersionExpiration: { NoncurrentDays: 1 },
              ExpiredObjectDeleteMarker: true,
              Status: "Enabled",
            }),
            Match.objectLike({
              ExpirationInDays: 1,
              Prefix: "renders/",
              Status: "Enabled",
            }),
            // An exact preview shows a sample, but it is still an image of a
            // template: it goes the same way, after a day.
            Match.objectLike({
              ExpirationInDays: 1,
              Prefix: "previews/",
              Status: "Enabled",
            }),
            // Issued certificates and class PDFs carry children's names.
            Match.objectLike({
              ExpirationInDays: 30,
              Prefix: "certs/",
              Status: "Enabled",
            }),
            Match.objectLike({
              ExpirationInDays: 30,
              Prefix: "classes/",
              Status: "Enabled",
            }),
          ],
        },
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      }),
    });
  });

  test("refuses requests without TLS", () => {
    const [bucket] = Object.keys(
      template.findResources("AWS::S3::Bucket", {
        Properties: { BucketName: name },
      }),
    );
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      Bucket: { Ref: bucket },
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    });
  });
});
