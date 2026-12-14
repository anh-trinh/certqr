import { existsSync } from "node:fs";
import { join } from "node:path";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, test, vi } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import { DEPLOY_ENVIRONMENTS, type DeployEnvironment } from "../lib/config.ts";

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

    // A stolen browser must not reach a bucket or table of someone else.
    test("limits each endpoint to our own buckets and table", () => {
      const [s3, dynamodb] = resourcesOf(template, "AWS::EC2::VPCEndpoint").map(
        (found) => JSON.stringify(found.PolicyDocument),
      );

      expect(s3).toContain(`certqr-${environment}-templates-`);
      expect(s3).toContain(`certqr-${environment}-files-`);
      expect(s3).not.toContain('"Resource":"*"');
      expect(dynamodb).toContain(`certqr-${environment}-main`);
      expect(dynamodb).not.toContain('"Resource":"*"');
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
      ).toEqual([
        ["pl-6ca54005", undefined, undefined, "tcp", 443, 443],
        ["pl-62a5400b", undefined, undefined, "tcp", 443, 443],
      ]);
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
        ReservedConcurrentExecutions: 5,
        VpcConfig: {
          SecurityGroupIds: [Match.anyValue()],
          SubnetIds: [Match.anyValue(), Match.anyValue()],
        },
        Environment: {
          Variables: {
            TEMPLATES_BUCKET: `certqr-${environment}-templates-778355769242`,
            FILES_BUCKET: `certqr-${environment}-files-778355769242`,
          },
        },
      });
      template.hasResourceProperties("AWS::Logs::LogGroup", {
        RetentionInDays: 30,
      });
    });

    test("may only read templates, write files and update job items", () => {
      const statements = resourcesOf(template, "AWS::IAM::Policy").flatMap(
        (policy) => policy.PolicyDocument.Statement,
      );

      expect(statements.map((s) => s.Action)).toEqual([
        "s3:GetObject",
        "s3:PutObject",
        "dynamodb:UpdateItem",
      ]);
      const [read, write, jobs] = statements.map((s) => JSON.stringify(s));
      expect(read).toContain("-templates-778355769242/library/*");
      expect(read).toContain("-templates-778355769242/workspace/*");
      expect(write).toContain("-files-778355769242/*");
      expect(jobs).toContain('"dynamodb:LeadingKeys":["JOB#*"]');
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
