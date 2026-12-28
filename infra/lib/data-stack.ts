import { fileURLToPath } from "node:url";
import {
  Duration,
  RemovalPolicy,
  Stack,
  aws_dynamodb as dynamodb,
  aws_iam as iam,
  aws_logs as logs,
  aws_s3 as s3,
  aws_s3_deployment as s3deploy,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { config, type DeployEnvironment } from "./config.ts";

const LIBRARY_DIR = fileURLToPath(
  new URL("../../services/api/src/templates/library", import.meta.url),
);

function stringKey(name: string): dynamodb.Attribute {
  return { name, type: dynamodb.AttributeType.STRING };
}

// A fixed name, so other stacks can point at the table without an export.
export function tableNameFor(environment: DeployEnvironment): string {
  return `certqr-${environment}-main`;
}

// Bucket names are global, so this one carries the account.
export function templatesBucketNameFor(environment: DeployEnvironment): string {
  return `certqr-${environment}-templates-${config.account}`;
}

export function filesBucketNameFor(environment: DeployEnvironment): string {
  return `certqr-${environment}-files-${config.account}`;
}

export class DataStack extends Stack {
  constructor(scope: Construct, id: string, environment: DeployEnvironment) {
    super(scope, id);
    const isProd = environment === "prod";
    new dynamodb.TableV2(this, "MainTable", {
      tableName: tableNameFor(environment),
      partitionKey: stringKey("PK"),
      sortKey: stringKey("SK"),
      globalSecondaryIndexes: [
        {
          indexName: "GSI1",
          partitionKey: stringKey("GSI1PK"),
          sortKey: stringKey("GSI1SK"),
        },
      ],
      billing: dynamodb.Billing.onDemand(),
      timeToLiveAttribute: "expiresAt",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    const templates = new s3.Bucket(this, "TemplatesBucket", {
      bucketName: templatesBucketNameFor(environment),
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: true,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    // A saved version never changes: every write here must say "only if new".
    templates.addToResourcePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ["s3:PutObject"],
        resources: [templates.arnForObjects("workspace/*")],
        conditions: { Null: { "s3:if-none-match": "true" } },
      }),
    );
    // Nor is one removed: the library copy role may delete anywhere else here.
    templates.addToResourcePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ["s3:DeleteObject", "s3:DeleteObjectVersion"],
        resources: [templates.arnForObjects("workspace/*")],
      }),
    );
    // Issued PNG and PDF files, which carry children's names (US-10). The
    // bucket is versioned, so a removal takes two steps: renders/ get a delete
    // marker after a day, then the old version goes a day after that. S3 runs
    // lifecycle once a day, so a render lives up to about three days (ADR
    // 0012). Nothing under renders/ or previews/ is kept, and issued
    // files under certs/ and classes/ go after 30 days.
    new s3.Bucket(this, "FilesBucket", {
      bucketName: filesBucketNameFor(environment),
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: true,
      lifecycleRules: [
        {
          noncurrentVersionExpiration: Duration.days(1),
          expiredObjectDeleteMarker: true,
        },
        { prefix: "renders/", expiration: Duration.days(1) },
        // Exact previews of a template, shown to an editor for a few minutes.
        { prefix: "previews/", expiration: Duration.days(1) },
        // Issued certificates and class PDFs (docs/data-model.md, Retention).
        { prefix: "certs/", expiration: Duration.days(30) },
        { prefix: "classes/", expiration: Duration.days(30) },
      ],
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    new s3deploy.BucketDeployment(this, "Library", {
      sources: [s3deploy.Source.asset(LIBRARY_DIR, { exclude: ["*.ts"] })],
      // The cast: aws-cdk-lib's types do not allow exactOptionalPropertyTypes.
      destinationBucket: templates as s3.IBucket,
      destinationKeyPrefix: "library/",
      logGroup: new logs.LogGroup(this, "LibraryLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      }),
    });
  }
}
