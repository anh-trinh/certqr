import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, test } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import {
  config,
  DEPLOY_ENVIRONMENTS,
  type DeployEnvironment,
} from "../lib/config.ts";

function templateFor(environment: DeployEnvironment) {
  const stage = new AppStage(createApp(), "Probe", { environment });
  return Template.fromStack(stage.edge);
}

function only(template: Template, type: string) {
  const found = Object.entries(template.findResources(type));
  expect(found).toHaveLength(1);
  const [logicalId, resource] = found[0]!;
  return { logicalId, resource, properties: resource.Properties };
}

describe.each(DEPLOY_ENVIRONMENTS)("%s web delivery", (environment) => {
  const template = templateFor(environment);
  const distribution = () =>
    only(template, "AWS::CloudFront::Distribution").properties
      .DistributionConfig;

  test("keeps the app bucket private", () => {
    const bucket = only(template, "AWS::S3::Bucket").properties;

    expect(bucket.BucketName).toBe(`certqr-${environment}-web-778355769242`);
    expect(bucket.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    });
    expect(bucket.WebsiteConfiguration).toBeUndefined();
  });

  test("refuses requests to the bucket without TLS", () => {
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

  test("lets only this distribution read the bucket, through OAC", () => {
    const control = only(template, "AWS::CloudFront::OriginAccessControl");
    const { logicalId } = only(template, "AWS::CloudFront::Distribution");

    expect(control.properties.OriginAccessControlConfig).toMatchObject({
      OriginAccessControlOriginType: "s3",
      SigningBehavior: "always",
      SigningProtocol: "sigv4",
    });
    expect(distribution().Origins[0].OriginAccessControlId).toEqual({
      "Fn::GetAtt": [control.logicalId, "Id"],
    });
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Allow",
            Action: "s3:GetObject",
            Principal: { Service: "cloudfront.amazonaws.com" },
            Condition: {
              StringEquals: {
                "AWS:SourceArn": Match.objectLike({
                  "Fn::Join": Match.arrayWith([
                    Match.arrayWith([{ Ref: logicalId }]),
                  ]),
                }),
              },
            },
          }),
        ]),
      },
    });
  });

  test("serves index.html for the root and for client routes", () => {
    expect(distribution().DefaultRootObject).toBe("index.html");
    expect(distribution().CustomErrorResponses).toEqual(
      [403, 404].map((code) => ({
        ErrorCode: code,
        ResponseCode: 200,
        ResponsePagePath: "/index.html",
      })),
    );
    expect(distribution().DefaultCacheBehavior.ViewerProtocolPolicy).toBe(
      "redirect-to-https",
    );
  });

  test("sends the security headers on every response", () => {
    const policy = only(template, "AWS::CloudFront::ResponseHeadersPolicy");
    const headers =
      policy.properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig;
    const { domainPrefix } = config.auth[environment];

    expect(distribution().DefaultCacheBehavior.ResponseHeadersPolicyId).toEqual(
      { Ref: policy.logicalId },
    );
    // No script-src, so scripts fall back to 'self' with no unsafe-inline.
    expect(headers.ContentSecurityPolicy).toEqual({
      ContentSecurityPolicy: [
        "default-src 'self'",
        `connect-src 'self' https://cognito-idp.ap-southeast-2.amazonaws.com https://${domainPrefix}.auth.ap-southeast-2.amazoncognito.com`,
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
      Override: true,
    });
    expect(headers.StrictTransportSecurity).toEqual({
      AccessControlMaxAgeSec: 31_536_000,
      IncludeSubdomains: true,
      Override: true,
    });
    expect(headers.ContentTypeOptions).toEqual({ Override: true });
    expect(headers.ReferrerPolicy).toEqual({
      ReferrerPolicy: "strict-origin-when-cross-origin",
      Override: true,
    });
  });

  test("publishes the bucket, the distribution and the app URL", () => {
    const bucket = only(template, "AWS::S3::Bucket");
    const dist = only(template, "AWS::CloudFront::Distribution");
    const outputs = template.findOutputs("*");

    expect(outputs.BucketName?.Value).toEqual({ Ref: bucket.logicalId });
    expect(outputs.DistributionId?.Value).toEqual({ Ref: dist.logicalId });
    expect(outputs.AppUrl?.Value).toEqual({
      "Fn::Join": [
        "",
        ["https://", { "Fn::GetAtt": [dist.logicalId, "DomainName"] }],
      ],
    });
  });
});

test.each([
  ["dev", "Delete"],
  ["prod", "Retain"],
] as const)(
  "the %s app bucket has removal policy %s",
  (environment, policy) => {
    const { resource } = only(templateFor(environment), "AWS::S3::Bucket");

    expect(resource.DeletionPolicy).toBe(policy);
    expect(resource.UpdateReplacePolicy).toBe(policy);
  },
);
