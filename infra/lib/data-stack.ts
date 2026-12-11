import { RemovalPolicy, Stack, aws_dynamodb as dynamodb } from "aws-cdk-lib";
import type { Construct } from "constructs";
import type { DeployEnvironment } from "./config.ts";

function stringKey(name: string): dynamodb.Attribute {
  return { name, type: dynamodb.AttributeType.STRING };
}

// A fixed name, so other stacks can point at the table without an export.
export function tableNameFor(environment: DeployEnvironment): string {
  return `certqr-${environment}-main`;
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
  }
}
