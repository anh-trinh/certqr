import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_s3 as s3,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { config, webBucketName, type DeployEnvironment } from "./config.ts";

export class EdgeStack extends Stack {
  readonly appUrl: string;

  constructor(scope: Construct, id: string, environment: DeployEnvironment) {
    super(scope, id);
    const isProd = environment === "prod";

    const bucket = new s3.Bucket(this, "WebBucket", {
      bucketName: webBucketName(environment),
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      // No autoDeleteObjects: its Lambda writes logs that never expire.
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    const distribution = new cloudfront.Distribution(this, "Web", {
      defaultRootObject: "index.html",
      defaultBehavior: {
        // The cast: aws-cdk-lib's types do not allow exactOptionalPropertyTypes.
        origin: origins.S3BucketOrigin.withOriginAccessControl(
          bucket as s3.IBucket,
        ),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders(this, environment),
      },
      // Client routes have no object; a private bucket answers 403 for those.
      // shortcut: applies to every behaviour, revisit when an API joins.
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 200,
        responsePagePath: "/index.html",
      })),
    });
    this.appUrl = `https://${distribution.distributionDomainName}`;

    new CfnOutput(this, "BucketName", { value: bucket.bucketName });
    new CfnOutput(this, "DistributionId", {
      value: distribution.distributionId,
    });
    new CfnOutput(this, "AppUrl", { value: this.appUrl });
  }
}

function securityHeaders(
  scope: Construct,
  environment: DeployEnvironment,
): cloudfront.ResponseHeadersPolicy {
  const { domainPrefix } = config.auth[environment];
  // The browser calls these two for discovery, tokens and revocation.
  const signInOrigins = [
    `https://cognito-idp.${config.region}.amazonaws.com`,
    `https://${domainPrefix}.auth.${config.region}.amazoncognito.com`,
  ];
  const contentSecurityPolicy = [
    "default-src 'self'",
    `connect-src 'self' ${signInOrigins.join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  return new cloudfront.ResponseHeadersPolicy(scope, "SecurityHeaders", {
    securityHeadersBehavior: {
      contentSecurityPolicy: { contentSecurityPolicy, override: true },
      strictTransportSecurity: {
        accessControlMaxAge: Duration.days(365),
        includeSubdomains: true,
        override: true,
      },
      contentTypeOptions: { override: true },
      referrerPolicy: {
        referrerPolicy:
          cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
        override: true,
      },
    },
  });
}
