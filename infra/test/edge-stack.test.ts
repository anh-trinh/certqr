import { Match, Template } from "aws-cdk-lib/assertions";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import {
  config,
  DEPLOY_ENVIRONMENTS,
  type DeployEnvironment,
} from "../lib/config.ts";

// A new stage bundles the API function, about 1 s idle and over 4 s with the
// whole suite running, too close to the 5 s default for a test that builds one.
const TIMEOUT_MS = 30_000;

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
    const fn = only(template, "AWS::CloudFront::Function");
    const rewrite = runInNewContext(
      `${fn.properties.FunctionCode}\nhandler`,
    ) as (event: { request: { uri: string } }) => { uri: string };
    const uriFor = (uri: string) => rewrite({ request: { uri } }).uri;

    expect(distribution().DefaultRootObject).toBe("index.html");
    expect(distribution().DefaultCacheBehavior.FunctionAssociations).toEqual([
      {
        EventType: "viewer-request",
        FunctionARN: { "Fn::GetAtt": [fn.logicalId, "FunctionARN"] },
      },
    ]);
    expect(
      ["/", "/workspaces", "/workspaces/ws-1/classes"].map(uriFor),
    ).toEqual(Array(3).fill("/index.html"));
    expect(
      ["/index.html", "/config.json", "/assets/app-3f9a.js"].map(uriFor),
    ).toEqual(["/index.html", "/config.json", "/assets/app-3f9a.js"]);
    expect(distribution().DefaultCacheBehavior.ViewerProtocolPolicy).toBe(
      "redirect-to-https",
    );
  });

  test("does not turn a missing file or an API error into the app page", () => {
    expect(distribution().CustomErrorResponses).toBeUndefined();
  });

  test("sends /api/* to the http api, uncached, with the caller's headers", () => {
    const api = only(template, "AWS::ApiGatewayV2::Api");
    const policy = only(template, "AWS::CloudFront::ResponseHeadersPolicy");
    const [behaviour] = distribution().CacheBehaviors;
    const origin = distribution().Origins.find(
      (candidate: { Id: string }) => candidate.Id === behaviour.TargetOriginId,
    );

    expect(distribution().CacheBehaviors).toHaveLength(1);
    expect(behaviour).toMatchObject({
      PathPattern: "/api/*",
      ViewerProtocolPolicy: "https-only",
      // AWS managed: CachingDisabled and AllViewerExceptHostHeader.
      CachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
      OriginRequestPolicyId: "b689b0a8-53d0-40ab-baf2-68738e2966ac",
      ResponseHeadersPolicyId: { Ref: policy.logicalId },
    });
    expect(behaviour.AllowedMethods).toEqual([
      "GET",
      "HEAD",
      "OPTIONS",
      "PUT",
      "PATCH",
      "POST",
      "DELETE",
    ]);
    expect(origin.DomainName).toEqual({
      "Fn::Join": [
        "",
        [{ Ref: api.logicalId }, ".execute-api.ap-southeast-2.amazonaws.com"],
      ],
    });
    expect(origin.CustomOriginConfig.OriginProtocolPolicy).toBe("https-only");
  });

  test("starts the api with no route, so nothing is open before the authorizer", () => {
    expect(template.findResources("AWS::ApiGatewayV2::Route")).toEqual({});
  });

  test("sends the security headers on every response", () => {
    const policy = only(template, "AWS::CloudFront::ResponseHeadersPolicy");
    const headers =
      policy.properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig;
    const { domainPrefix } = config.auth[environment];

    expect(distribution().DefaultCacheBehavior.ResponseHeadersPolicyId).toEqual(
      { Ref: policy.logicalId },
    );
    // No script-src, so scripts fall back to 'self' with no unsafe-inline. A
    // template preview is a srcdoc frame, which inherits this policy: it needs
    // inline styles and the signed link to a preview PNG, and nothing more.
    expect(headers.ContentSecurityPolicy).toEqual({
      ContentSecurityPolicy: [
        "default-src 'self'",
        `connect-src 'self' https://cognito-idp.ap-southeast-2.amazonaws.com https://${domainPrefix}.auth.ap-southeast-2.amazoncognito.com`,
        "style-src 'self' 'unsafe-inline'",
        `img-src 'self' data: https://certqr-${environment}-files-${config.account}.s3.ap-southeast-2.amazonaws.com/previews/`,
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "frame-src https://scratch.mit.edu",
      ].join("; "),
      Override: true,
    });
    const policyText = headers.ContentSecurityPolicy.ContentSecurityPolicy;
    expect(policyText).not.toContain("script-src");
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
  TIMEOUT_MS,
);
