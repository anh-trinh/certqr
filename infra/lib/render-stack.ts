import { fileURLToPath } from "node:url";
import {
  Duration,
  RemovalPolicy,
  Stack,
  aws_cloudwatch as cloudwatch,
  aws_ec2 as ec2,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_logs as logs,
  aws_sqs as sqs,
} from "aws-cdk-lib";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";
import { config, type DeployEnvironment } from "./config.ts";
import { MAX_RECEIVES } from "../../services/render/src/certificates/worker.ts";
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
// The queue takes at most the five above; the rest stay for template previews.
const PREVIEW_CONCURRENCY = 2;
const RENDER_TIMEOUT_SECONDS = 30;

export function issueQueueName(environment: DeployEnvironment): string {
  return `certqr-${environment}-issue`;
}

// A fixed name, so the measurement script can find the function.
export function renderFunctionName(environment: DeployEnvironment): string {
  return `certqr-${environment}-render`;
}

// The renderer draws hostile HTML, so its network reaches S3
// and DynamoDB only (docs/threat-model.md, T01). No NAT, no interface endpoint.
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
    // Written out, not grants: exactly these actions, here and on the endpoints.
    const allowed = [
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [
          objectArn(templates, "library/*"),
          objectArn(templates, "workspace/*"),
        ],
      }),
      // The one-page PDFs the class PDF is joined from.
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [objectArn(files, "certs/*.pdf")],
      }),
      new iam.PolicyStatement({
        actions: ["s3:PutObject"],
        // Only where the handler writes; each prefix has a lifecycle rule.
        resources: [
          objectArn(files, "renders/*"),
          objectArn(files, "previews/*"),
          objectArn(files, "certs/*"),
          objectArn(files, "classes/*"),
        ],
      }),
    ];
    // TransactWriteItems is authorised as UpdateItem; no scan, query or put.
    const tableName = tableNameFor(environment);
    const onItems = (action: string, keys: string[]) =>
      new iam.PolicyStatement({
        actions: [action],
        resources: [
          this.formatArn({
            service: "dynamodb",
            resource: "table",
            resourceName: tableName,
          }),
        ],
        conditions: {
          "ForAllValues:StringLike": { "dynamodb:LeadingKeys": keys },
        },
      });
    const tableAllowed = [
      onItems("dynamodb:GetItem", ["JOB#*", "CLASS#*", "WS#*"]),
      onItems("dynamodb:UpdateItem", ["JOB#*", "CLASS#*"]),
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
    this.addGatewayEndpoint(
      vpc,
      "S3",
      ec2.GatewayVpcEndpointAwsService.S3,
      allowed,
    );
    this.addGatewayEndpoint(
      vpc,
      "DynamoDb",
      ec2.GatewayVpcEndpointAwsService.DYNAMODB,
      tableAllowed,
    );
    // The cast: aws-cdk-lib's types do not allow exactOptionalPropertyTypes.
    const network = vpc as ec2.IVpc;

    const securityGroup = new ec2.SecurityGroup(this, "RenderSecurityGroup", {
      vpc: network,
      allowAllOutbound: false,
      description: "Render function: the S3 endpoint only",
    });
    for (const prefixList of Object.values(config.gatewayPrefixLists)) {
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
      timeout: Duration.seconds(RENDER_TIMEOUT_SECONDS),
      reservedConcurrentExecutions:
        MAX_CONCURRENT_RENDERS + PREVIEW_CONCURRENCY,
      logGroup: new logs.LogGroup(this, "RenderLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      }),
      vpc: network,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [securityGroup],
      environment: {
        TEMPLATES_BUCKET: templates,
        FILES_BUCKET: files,
        TABLE_NAME: tableName,
      },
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
    for (const statement of [...allowed, ...tableAllowed]) {
      handler.addToRolePolicy(statement);
    }
    this.addIssueQueue(handler, environment);
  }

  // The Lambda service polls, so the function needs no network path to SQS.
  private addIssueQueue(
    handler: lambda.Function,
    environment: DeployEnvironment,
  ): void {
    const encrypted = {
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    };
    const deadLetters = new sqs.Queue(this, "IssueDeadLetters", {
      ...encrypted,
      queueName: `${issueQueueName(environment)}-dlq`,
      retentionPeriod: Duration.days(14),
    });
    const queue = new sqs.Queue(this, "IssueQueue", {
      ...encrypted,
      queueName: issueQueueName(environment),
      visibilityTimeout: Duration.seconds(6 * RENDER_TIMEOUT_SECONDS),
      // The cast: as for the VPC above.
      deadLetterQueue: {
        queue: deadLetters as sqs.IQueue,
        maxReceiveCount: MAX_RECEIVES,
      },
    });
    new cloudwatch.Alarm(this, "IssueDeadLettersAlarm", {
      metric: deadLetters.metricApproximateNumberOfMessagesVisible(),
      threshold: 0,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    handler.addEventSource(
      new SqsEventSource(queue as sqs.IQueue, {
        batchSize: 1,
        maxConcurrency: MAX_CONCURRENT_RENDERS,
        reportBatchItemFailures: true,
      }),
    );
  }

  private addGatewayEndpoint(
    vpc: ec2.Vpc,
    id: string,
    service: ec2.GatewayVpcEndpointAwsService,
    allowed: iam.PolicyStatement[],
  ): void {
    const endpoint = vpc.addGatewayEndpoint(id, { service });
    for (const statement of allowed) {
      endpoint.addToPolicy(
        new iam.PolicyStatement({
          principals: [new iam.AnyPrincipal()],
          actions: statement.actions,
          // No conditions: EC2 refuses "JOB#*" here, as it wants six characters
          // beside a wildcard. The key limit stays on the role.
          resources: statement.resources,
        }),
      );
    }
  }
}
