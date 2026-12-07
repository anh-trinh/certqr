import { RemovalPolicy, Stack, aws_dynamodb as dynamodb } from "aws-cdk-lib";
import type { Construct } from "constructs";
import type { DeployEnvironment } from "./config.ts";

function stringKey(name: string): dynamodb.Attribute {
  return { name, type: dynamodb.AttributeType.STRING };
}

export class DataStack extends Stack {
  constructor(scope: Construct, id: string, environment: DeployEnvironment) {
    super(scope, id);
    const isProd = environment === "prod";
    new dynamodb.TableV2(this, "MainTable", {
      tableName: `certqr-${environment}-main`,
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
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
  }
}
