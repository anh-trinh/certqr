import { fileURLToPath } from "node:url";
import {
  Duration,
  RemovalPolicy,
  Stack,
  aws_ec2 as ec2,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_logs as logs,
} from "aws-cdk-lib";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";
import { config, type DeployEnvironment } from "./config.ts";
import {
  filesBucketNameFor,
  tableNameFor,
  templatesBucketNameFor,
} from "./data-stack.ts";

const RENDER_ENTRY = fileURLToPath(
  new URL("../../services/render/src/certificates/lambda.ts", import.meta.url),
);
// Fixed, so CDK never has to look them up in the account.
const ZONES = [`${config.region}a`, `${config.region}b`];
const MAX_CONCURRENT_RENDERS = 5;

// A fixed name, so the measurement script can find the function.
export function renderFunctionName(environment: DeployEnvironment): string {
  return `certqr-${environment}-render`;
}

// The renderer draws hostile HTML, so its network reaches S3 and DynamoDB and
// nothing else (docs/threat-model.md, T01). No NAT, no interface endpoint.
export class RenderStack extends Stack {
  override get availabilityZones(): string[] {
    return ZONES;
  }

  constructor(scope: Construct, id: string, environment: DeployEnvironment) {
    super(scope, id);
    const isProd = environment === "prod";
    const templates = templatesBucketNameFor(environment);
    const files = filesBucketNameFor(environment);
    const objectArn = (bucket: string, prefix: string) =>
      this.formatArn({
        service: "s3",
        region: "",
        account: "",
        resource: bucket,
        resourceName: prefix,
      });
    const tableArn = this.formatArn({
      service: "dynamodb",
      resource: "table",
      resourceName: tableNameFor(environment),
    });
    // Written out, not grants: exactly these actions, here and on the endpoints.
    const allowed = [
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [
          objectArn(templates, "library/*"),
          objectArn(templates, "workspace/*"),
        ],
      }),
      new iam.PolicyStatement({
        actions: ["s3:PutObject"],
        resources: [objectArn(files, "*")],
      }),
      new iam.PolicyStatement({
        actions: ["dynamodb:UpdateItem"],
        resources: [tableArn],
        conditions: {
          "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["JOB#*"] },
        },
      }),
    ];

    const vpc = new ec2.Vpc(this, "Vpc", {
      natGateways: 0,
      createInternetGateway: false,
      subnetConfiguration: [
        {
          name: "isolated",
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          cidrMask: 24,
        },
      ],
    });
    this.addEndpoints(vpc, allowed);
    // The cast: aws-cdk-lib's types do not allow exactOptionalPropertyTypes.
    const network = vpc as ec2.IVpc;

    const securityGroup = new ec2.SecurityGroup(this, "RenderSecurityGroup", {
      vpc: network,
      allowAllOutbound: false,
      description: "Render function: the S3 and DynamoDB endpoints only",
    });
    const { s3, dynamodb } = config.gatewayPrefixLists;
    for (const prefixList of [s3, dynamodb]) {
      securityGroup.addEgressRule(
        ec2.Peer.prefixList(prefixList),
        ec2.Port.tcp(443),
      );
    }

    const handler = new NodejsFunction(this, "RenderFunction", {
      functionName: renderFunctionName(environment),
      entry: RENDER_ENTRY,
      runtime: lambda.Runtime.NODEJS_24_X,
      // The Chromium in @sparticuz/chromium's package is x64 only.
      architecture: lambda.Architecture.X86_64,
      memorySize: 2048,
      timeout: Duration.seconds(30),
      reservedConcurrentExecutions: MAX_CONCURRENT_RENDERS,
      logGroup: new logs.LogGroup(this, "RenderLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      }),
      vpc: network,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [securityGroup],
      environment: { TEMPLATES_BUCKET: templates, FILES_BUCKET: files },
      bundling: {
        format: OutputFormat.ESM,
        // Installed, not bundled: Chromium is read from the package's files.
        nodeModules: ["@sparticuz/chromium", "puppeteer-core"],
        commandHooks: {
          beforeBundling: () => [],
          beforeInstall: () => [],
          afterBundling: (input, output) => [
            `node -e "require('node:fs').cpSync(process.argv[1],process.argv[2],{recursive:true})" "${input}/services/render/fonts" "${output}/fonts"`,
          ],
        },
      },
    });
    for (const statement of allowed) handler.addToRolePolicy(statement);
  }

  private addEndpoints(vpc: ec2.Vpc, allowed: iam.PolicyStatement[]): void {
    for (const [id, service, prefix] of [
      ["S3", ec2.GatewayVpcEndpointAwsService.S3, "s3:"],
      ["DynamoDb", ec2.GatewayVpcEndpointAwsService.DYNAMODB, "dynamodb:"],
    ] as const) {
      const endpoint = vpc.addGatewayEndpoint(id, { service });
      for (const statement of allowed) {
        if (!statement.actions[0]!.startsWith(prefix)) continue;
        endpoint.addToPolicy(
          new iam.PolicyStatement({
            principals: [new iam.AnyPrincipal()],
            actions: statement.actions,
            resources: statement.resources,
          }),
        );
      }
    }
  }
}
