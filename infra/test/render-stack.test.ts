import { existsSync } from "node:fs";
import { join } from "node:path";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, test, vi } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import {
  config,
  DEPLOY_ENVIRONMENTS,
  type DeployEnvironment,
} from "../lib/config.ts";

// The other tests skip this bundle (vitest.config.mjs); here it is built.
vi.stubEnv("CDK_CONTEXT_JSON", "{}");

// Bundling installs Chromium beside the function.
const TIMEOUT_MS = 120_000;

function renderStack(environment: DeployEnvironment) {
  const app = createApp();
  const stage = new AppStage(app, "Probe", { environment });
  return { app, template: Template.fromStack(stage.render) };
}

const resourcesOf = (template: Template, type: string) =>
  Object.values(template.findResources(type)).map((found) => found.Properties);

describe.each(DEPLOY_ENVIRONMENTS)(
  "the %s render stack",
  (environment) => {
    const { app, template } = renderStack(environment);

    test("has two isolated subnets and no way to the internet", () => {
      template.resourceCountIs("AWS::EC2::Subnet", 2);
      for (const type of [
        "AWS::EC2::NatGateway",
        "AWS::EC2::InternetGateway",
        "AWS::EC2::EgressOnlyInternetGateway",
        "AWS::EC2::EIP",
        "AWS::EC2::Route",
      ]) {
        template.resourceCountIs(type, 0);
      }
      for (const subnet of resourcesOf(template, "AWS::EC2::Subnet")) {
        expect(subnet.MapPublicIpOnLaunch).toBe(false);
      }
    });

    test("has gateway endpoints for S3 and DynamoDB and no other", () => {
      const endpoints = resourcesOf(template, "AWS::EC2::VPCEndpoint");

      expect(endpoints.map((found) => found.VpcEndpointType)).toEqual([
        "Gateway",
        "Gateway",
      ]);
      const services = JSON.stringify(endpoints.map((f) => f.ServiceName));
      expect(services).toContain(".s3");
      expect(services).toContain(".dynamodb");
    });

    // A stolen browser must not reach a bucket of someone else.
    test("limits the endpoint to our own buckets", () => {
      const [s3] = resourcesOf(template, "AWS::EC2::VPCEndpoint").map((found) =>
        JSON.stringify(found.PolicyDocument),
      );

      expect(s3).toContain(`certqr-${environment}-templates-`);
      expect(s3).toContain(`certqr-${environment}-files-`);
      expect(s3).not.toContain('"Resource":"*"');
    });

    test("lets traffic out only to the two endpoints, on 443", () => {
      const [group] = resourcesOf(template, "AWS::EC2::SecurityGroup");
      template.resourceCountIs("AWS::EC2::SecurityGroup", 1);
      template.resourceCountIs("AWS::EC2::SecurityGroupIngress", 0);
      expect(group!.SecurityGroupIngress).toBeUndefined();

      const egress = [
        ...(group!.SecurityGroupEgress ?? []),
        ...resourcesOf(template, "AWS::EC2::SecurityGroupEgress"),
      ];
      expect(
        egress.map((r) => [
          r.DestinationPrefixListId,
          r.CidrIp,
          r.CidrIpv6,
          r.IpProtocol,
          r.FromPort,
          r.ToPort,
        ]),
      ).toEqual(
        Object.values(config.gatewayPrefixLists).map((id) => [
          id,
          undefined,
          undefined,
          "tcp",
          443,
          443,
        ]),
      );
    });

    test("runs the function inside that network with fixed limits", () => {
      template.resourceCountIs("AWS::Lambda::Function", 1);
      template.hasResourceProperties("AWS::Lambda::Function", {
        FunctionName: `certqr-${environment}-render`,
        Runtime: "nodejs24.x",
        Architectures: ["x86_64"],
        Handler: "index.handler",
        MemorySize: 2048,
        Timeout: 30,
        ReservedConcurrentExecutions: 7,
        VpcConfig: {
          SecurityGroupIds: [Match.anyValue()],
          SubnetIds: [Match.anyValue(), Match.anyValue()],
        },
        Environment: {
          Variables: {
            TEMPLATES_BUCKET: `certqr-${environment}-templates-778355769242`,
            FILES_BUCKET: `certqr-${environment}-files-778355769242`,
            TABLE_NAME: `certqr-${environment}-main`,
          },
        },
      });
      template.hasResourceProperties("AWS::Logs::LogGroup", {
        RetentionInDays: 30,
      });
    });

    test("may only read templates, write files and update its items", () => {
      const statements = resourcesOf(template, "AWS::IAM::Policy").flatMap(
        (policy) => policy.PolicyDocument.Statement,
      );

      expect(statements.map((s) => s.Action)).toEqual([
        "s3:GetObject",
        "s3:GetObject",
        "s3:PutObject",
        "dynamodb:GetItem",
        "dynamodb:UpdateItem",
        // What the Lambda service needs to poll the issue queue, no sending.
        [
          "sqs:ReceiveMessage",
          "sqs:ChangeMessageVisibility",
          "sqs:GetQueueUrl",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes",
        ],
      ]);
      const [read, pages, write, get, update] = statements.map((s) =>
        JSON.stringify(s),
      );
      // Only the one-page PDFs it joins: no PNG, no preview.
      expect(pages).toContain("-files-778355769242/certs/*.pdf");
      expect(read).toContain("-templates-778355769242/library/*");
      expect(read).toContain("-templates-778355769242/workspace/*");
      expect(write).toContain("-files-778355769242/renders/*");
      expect(write).toContain("-files-778355769242/previews/*");
      expect(write).toContain("-files-778355769242/certs/*");
      expect(write).toContain("-files-778355769242/classes/*");
      expect(write).not.toContain("-files-778355769242/*");
      expect(get).toContain(`table/certqr-${environment}-main`);
      expect(get).toContain(
        '"dynamodb:LeadingKeys":["JOB#*","CLASS#*","WS#*"]',
      );
      // Never a workspace, class or template item.
      expect(update).toContain('"dynamodb:LeadingKeys":["JOB#*","CLASS#*"]');
    });

    // The same scope on the endpoint: a stolen browser may not put anywhere else.
    test("lets the endpoint write only where the handler does", () => {
      const [s3] = resourcesOf(template, "AWS::EC2::VPCEndpoint").map((found) =>
        JSON.stringify(found.PolicyDocument),
      );

      expect(s3).toContain("-files-778355769242/renders/*");
      expect(s3).toContain("-files-778355769242/previews/*");
      expect(s3).toContain("-files-778355769242/certs/*");
      expect(s3).toContain("-files-778355769242/classes/*");
      expect(s3).not.toContain("-files-778355769242/*");
    });

    // EC2 refuses a condition value such as "JOB#*" in an endpoint policy, which
    // failed the deployment. The key limit is on the role (tested above).
    test("limits the DynamoDB endpoint to two actions on our table", () => {
      const [, dynamo] = resourcesOf(template, "AWS::EC2::VPCEndpoint").map(
        (found) => found.PolicyDocument.Statement,
      );

      expect(dynamo.map((s: { Action: string }) => s.Action)).toEqual([
        "dynamodb:GetItem",
        "dynamodb:UpdateItem",
      ]);
      for (const statement of dynamo) {
        expect(statement.Condition).toBeUndefined();
        expect(JSON.stringify(statement.Resource)).toContain(
          `table/certqr-${environment}-main`,
        );
      }
    });

    test("queues renders with a dead-letter queue after three attempts", () => {
      template.resourceCountIs("AWS::SQS::Queue", 2);
      template.hasResourceProperties("AWS::SQS::Queue", {
        QueueName: `certqr-${environment}-issue`,
        // Six times the render timeout.
        VisibilityTimeout: 180,
        SqsManagedSseEnabled: true,
        RedrivePolicy: {
          deadLetterTargetArn: Match.anyValue(),
          maxReceiveCount: 3,
        },
      });
      template.hasResourceProperties("AWS::SQS::Queue", {
        QueueName: `certqr-${environment}-issue-dlq`,
        SqsManagedSseEnabled: true,
      });
      for (const policy of resourcesOf(template, "AWS::SQS::QueuePolicy")) {
        expect(JSON.stringify(policy.PolicyDocument)).toContain(
          '"aws:SecureTransport":"false"',
        );
      }
      template.resourceCountIs("AWS::SQS::QueuePolicy", 2);
    });

    test("raises an alarm as soon as a message is dead-lettered", () => {
      template.hasResourceProperties("AWS::CloudWatch::Alarm", {
        Namespace: "AWS/SQS",
        MetricName: "ApproximateNumberOfMessagesVisible",
        Threshold: 0,
        ComparisonOperator: "GreaterThanThreshold",
        EvaluationPeriods: 1,
        TreatMissingData: "notBreaching",
      });
    });

    test("takes one message at a time, at most five in parallel", () => {
      template.hasResourceProperties("AWS::Lambda::EventSourceMapping", {
        BatchSize: 1,
        ScalingConfig: { MaximumConcurrency: 5 },
        FunctionResponseTypes: ["ReportBatchItemFailures"],
      });
    });

    test("ships the fonts and Chromium with the code", () => {
      const [handler] = resourcesOf(template, "AWS::Lambda::Function");
      const asset = join(
        app.outdir,
        `asset.${String(handler!.Code.S3Key).replace(".zip", "")}`,
      );

      for (const file of [
        "index.mjs",
        "fonts/fonts.css",
        "node_modules/@sparticuz/chromium/bin/chromium.br",
        "node_modules/puppeteer-core/package.json",
      ]) {
        expect(existsSync(join(asset, file)), file).toBe(true);
      }
    });
  },
  TIMEOUT_MS,
);
