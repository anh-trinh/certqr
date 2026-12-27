import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  aws_apigatewayv2 as apigwv2,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_s3 as s3,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { config, webBucketName, type DeployEnvironment } from "./config.ts";
import { filesBucketNameFor } from "./data-stack.ts";

// A path with no file extension is a client route. CloudFront Functions JS 2.0.
const SPA_ROUTING = `function handler(event) {
  var request = event.request;
  if (request.uri.split("/").pop().indexOf(".") === -1) {
    request.uri = "/index.html";
  }
  return request;
}`;

export class EdgeStack extends Stack {
  readonly appUrl: string;
  readonly httpApiId: string;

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

    // No route yet: ApiStack adds them with the authorizer, because it needs
    // the user pool and the pool needs this distribution's URL.
    const httpApi = new apigwv2.HttpApi(this, "Api", {
      apiName: `certqr-${environment}-api`,
    });
    this.httpApiId = httpApi.apiId;

    const headers = securityHeaders(this, environment);
    // Client routes have no object. Rewriting the request, rather than the
    // 403 and 404 answers, leaves a missing file and an API error as they are.
    const spaRouting = new cloudfront.Function(this, "SpaRouting", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(SPA_ROUTING),
    });

    const distribution = new cloudfront.Distribution(this, "Web", {
      defaultRootObject: "index.html",
      defaultBehavior: {
        // The cast: aws-cdk-lib's types do not allow exactOptionalPropertyTypes.
        origin: origins.S3BucketOrigin.withOriginAccessControl(
          bucket as s3.IBucket,
        ),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: headers,
        functionAssociations: [
          {
            function: spaRouting,
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(
            `${httpApi.apiId}.execute-api.${this.region}.amazonaws.com`,
            { protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY },
          ),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          // Passes Authorization on; the gateway checks it. Host stays the gateway's.
          originRequestPolicy:
            cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: headers,
        },
      },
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
  // Where the exact preview's PNG is read from, by a link signed for 5 minutes.
  const previewOrigin = `https://${filesBucketNameFor(environment)}.s3.${config.region}.amazonaws.com/previews/`;
  // No script-src: scripts stay on 'self'. The inline styles are for the
  // template preview, a sandboxed srcdoc frame that inherits this policy.
  const contentSecurityPolicy = [
    "default-src 'self'",
    `connect-src 'self' ${signInOrigins.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${previewOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    // The player a teacher opens to check a project, and nothing else from
    // Scratch (ADR 0021).
    "frame-src https://scratch.mit.edu",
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
