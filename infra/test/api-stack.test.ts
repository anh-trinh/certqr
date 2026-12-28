import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, test, vi } from "vitest";
import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import {
  config,
  DEPLOY_ENVIRONMENTS,
  type DeployEnvironment,
} from "../lib/config.ts";

// The function refuses to load without these.
vi.stubEnv("TABLE_NAME", "certqr-test-main");
vi.stubEnv("APP_URL", "https://app.example.test");
vi.stubEnv("TEMPLATES_BUCKET", "certqr-test-templates");
vi.stubEnv("FILES_BUCKET", "certqr-test-files");
vi.stubEnv("RENDER_FUNCTION", "certqr-test-render");
vi.stubEnv("ISSUE_QUEUE_URL", "https://sqs.example.test/certqr-test-issue");
const { routes: handled } = await import("../../services/api/src/api.ts");
vi.unstubAllEnvs();

// Bundling the function costs a second or two on top of the CDK cold start.
const TIMEOUT_MS = 60_000;

function stageFor(environment: DeployEnvironment) {
  return new AppStage(createApp(), "Probe", { environment });
}

function only(template: Template, type: string) {
  const found = Object.entries(template.findResources(type));
  expect(found).toHaveLength(1);
  const [logicalId, resource] = found[0]!;
  return { logicalId, resource, properties: resource.Properties };
}

describe.each(DEPLOY_ENVIRONMENTS)("%s api", (environment) => {
  const stage = stageFor(environment);
  const api = Template.fromStack(stage.api);

  test(
    "puts the authorizer and the openid scope on every route in every stack",
    () => {
      const templates = [stage.data, stage.auth, stage.edge, stage.api].map(
        (stack) => Template.fromStack(stack),
      );
      const routes = templates.flatMap((template) =>
        Object.values(template.findResources("AWS::ApiGatewayV2::Route")),
      );

      // A check over zero routes would pass whatever the stacks do.
      const deployed = routes.map((route) => route.Properties.RouteKey).sort();
      expect(deployed).toEqual([
        "DELETE /api/workspaces/{workspaceId}/classes/{classId}/students/{studentId}",
        "DELETE /api/workspaces/{workspaceId}/classes/{classId}/students/{studentId}/confirmation",
        "DELETE /api/workspaces/{workspaceId}/invites/{inviteId}",
        "GET /api/library",
        "GET /api/library/{libraryId}",
        "GET /api/me",
        "GET /api/workspaces",
        "GET /api/workspaces/{workspaceId}",
        "GET /api/workspaces/{workspaceId}/classes",
        "GET /api/workspaces/{workspaceId}/classes/{classId}",
        "GET /api/workspaces/{workspaceId}/classes/{classId}/students",
        "GET /api/workspaces/{workspaceId}/invites",
        "GET /api/workspaces/{workspaceId}/issue-jobs/{jobId}",
        "GET /api/workspaces/{workspaceId}/issue-jobs/{jobId}/downloads",
        "GET /api/workspaces/{workspaceId}/members",
        "GET /api/workspaces/{workspaceId}/templates",
        "GET /api/workspaces/{workspaceId}/templates/{templateId}/versions/{version}",
        "PATCH /api/workspaces/{workspaceId}/classes/{classId}/students/{studentId}",
        "POST /api/invites/accept",
        "POST /api/workspaces",
        "POST /api/workspaces/{workspaceId}/classes",
        "POST /api/workspaces/{workspaceId}/classes/{classId}/issue",
        "POST /api/workspaces/{workspaceId}/classes/{classId}/students",
        "POST /api/workspaces/{workspaceId}/invites",
        "POST /api/workspaces/{workspaceId}/templates",
        "POST /api/workspaces/{workspaceId}/templates/check",
        "POST /api/workspaces/{workspaceId}/templates/{templateId}/versions",
        "POST /api/workspaces/{workspaceId}/templates/{templateId}/versions/{version}/preview",
        "PUT /api/workspaces/{workspaceId}/classes/{classId}/students/{studentId}/confirmation",
      ]);
      // A key that differs between the two lists would answer 404 after deploy.
      expect(Object.keys(handled).sort()).toEqual(deployed);
      for (const { Properties: route } of routes) {
        expect(route.AuthorizationType).toBe("JWT");
        expect(route.AuthorizerId).toBeDefined();
        expect(route.AuthorizationScopes).toEqual(["openid"]);
      }
    },
    TIMEOUT_MS,
  );

  test("accepts only access tokens for this pool and this client", () => {
    const authorizer = only(api, "AWS::ApiGatewayV2::Authorizer").properties;

    expect(authorizer.AuthorizerType).toBe("JWT");
    expect(authorizer.IdentitySource).toEqual([
      "$request.header.Authorization",
    ]);
    expect(authorizer.JwtConfiguration.Issuer).toBeDefined();
    expect(JSON.stringify(authorizer.JwtConfiguration.Issuer)).toContain(
      "cognito-idp.ap-southeast-2.amazonaws.com",
    );
    expect(authorizer.JwtConfiguration.Audience).toHaveLength(1);
  });

  test("runs the api function on Node.js 24 with arm64, 512 MB and 10 s", () => {
    const fn = only(api, "AWS::Lambda::Function").properties;
    const { domainPrefix } = config.auth[environment];

    expect(fn).toMatchObject({
      Runtime: "nodejs24.x",
      Architectures: ["arm64"],
      MemorySize: 512,
      Timeout: 10,
      Handler: "index.handler",
      Environment: {
        Variables: {
          TABLE_NAME: `certqr-${environment}-main`,
          TEMPLATES_BUCKET: `certqr-${environment}-templates-${config.account}`,
          FILES_BUCKET: `certqr-${environment}-files-${config.account}`,
          RENDER_FUNCTION: `certqr-${environment}-render`,
          ISSUE_QUEUE_URL: expect.anything(),
          // The distribution's address, imported from the edge stack.
          APP_URL: expect.objectContaining({ "Fn::Join": expect.anything() }),
          USER_INFO_URL: `https://${domainPrefix}.auth.ap-southeast-2.amazoncognito.com/oauth2/userInfo`,
        },
      },
    });
  });

  test("grants only the actions the api uses, each on its own resource", () => {
    const policy = only(api, "AWS::IAM::Policy").properties;
    const statements = policy.PolicyDocument.Statement as {
      Action: string | string[];
      Resource: unknown;
    }[];

    expect(statements.map((statement) => statement.Action)).toEqual([
      [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Query",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
      ],
      "dynamodb:Query",
      ["s3:GetObject", "s3:PutObject"],
      "s3:GetObject",
      "s3:GetObject",
      "s3:GetObject",
      "lambda:InvokeFunction",
      "sqs:SendMessage",
    ]);
    const [table, index, saved, library, previews, issued, render, queue] =
      statements.map((statement) => JSON.stringify(statement.Resource));
    // To sign download links: read only, the issued files and class PDFs.
    expect(issued).toContain(
      `:s3:::certqr-${environment}-files-${config.account}/certs/*"`,
    );
    expect(issued).toContain(
      `:s3:::certqr-${environment}-files-${config.account}/classes/*"`,
    );
    expect(table).toContain(`:table/certqr-${environment}-main"`);
    expect(index).toContain(`:table/certqr-${environment}-main/index/GSI1"`);
    // Saved versions are written and read; nothing else is written here.
    expect(saved).toContain(
      `:s3:::certqr-${environment}-templates-${config.account}/workspace/*"`,
    );
    // Read only: the library is a deploy artefact, not the api's to change.
    expect(library).toContain(
      `:s3:::certqr-${environment}-templates-${config.account}/library/*"`,
    );
    // Read only, and only the previews that expire.
    expect(previews).toContain(
      `:s3:::certqr-${environment}-files-${config.account}/previews/*"`,
    );
    // This one function, not a wildcard.
    expect(render).toContain(`:function:certqr-${environment}-render"`);
    expect(render).not.toContain("*");
    expect(queue).toContain(`:certqr-${environment}-issue"`);
    expect(queue).not.toContain("*");
  });

  test("keeps the function logs for 30 days in a group of its own", () => {
    const group = only(api, "AWS::Logs::LogGroup");
    const fn = only(api, "AWS::Lambda::Function").properties;

    expect(group.properties.RetentionInDays).toBe(30);
    expect(fn.LoggingConfig).toEqual({
      LogGroup: { Ref: group.logicalId },
    });
  });

  test("lets only this api call the function", () => {
    api.hasResourceProperties("AWS::Lambda::Permission", {
      Action: "lambda:InvokeFunction",
      Principal: "apigateway.amazonaws.com",
      SourceArn: Match.anyValue(),
    });
  });
});

test.each([
  ["dev", "Delete"],
  ["prod", "Retain"],
] as const)(
  "the %s api log group has removal policy %s",
  (environment, policy) => {
    const template = Template.fromStack(stageFor(environment).api);
    const { resource } = only(template, "AWS::Logs::LogGroup");

    expect(resource.DeletionPolicy).toBe(policy);
  },
  TIMEOUT_MS,
);
