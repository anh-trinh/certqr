import { fileURLToPath } from "node:url";
import {
  ArnFormat,
  Duration,
  RemovalPolicy,
  Stack,
  aws_apigatewayv2 as apigwv2,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_logs as logs,
} from "aws-cdk-lib";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";
import { config, type DeployEnvironment } from "./config.ts";
import {
  filesBucketNameFor,
  tableNameFor,
  templatesBucketNameFor,
} from "./data-stack.ts";
import { issueQueueName, renderFunctionName } from "./render-stack.ts";

export interface ApiStackProps {
  environment: DeployEnvironment;
  httpApiId: string;
  issuerUrl: string;
  clientId: string;
  webUrl: string;
}

const API_ENTRY = fileURLToPath(
  new URL("../../services/api/src/api.ts", import.meta.url),
);

// An ID token has no scope claim, so it fails this check at the gateway.
const REQUIRED_SCOPES = ["openid"];

export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id);
    const { environment } = props;
    const isProd = environment === "prod";
    const { domainPrefix } = config.auth[environment];
    const tableName = tableNameFor(environment);
    const templatesBucket = templatesBucketNameFor(environment);
    const filesBucket = filesBucketNameFor(environment);
    const renderFunction = renderFunctionName(environment);
    const issueQueue = issueQueueName(environment);

    const logGroup = new logs.LogGroup(this, "ApiLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    const handler = new NodejsFunction(this, "ApiFunction", {
      entry: API_ENTRY,
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(10),
      logGroup,
      environment: {
        TABLE_NAME: tableName,
        TEMPLATES_BUCKET: templatesBucket,
        FILES_BUCKET: filesBucket,
        RENDER_FUNCTION: renderFunction,
        // Built from the name, so this stack does not depend on the queue's.
        ISSUE_QUEUE_URL: `https://sqs.${config.region}.amazonaws.com/${config.account}/${issueQueue}`,
        APP_URL: props.webUrl,
        USER_INFO_URL: `https://${domainPrefix}.auth.${config.region}.amazoncognito.com/oauth2/userInfo`,
      },
    });

    // Written out, not grantReadWriteData: no Scan or batch actions. Delete is
    // for issuing, which moves each student to its certificate ID.
    const tableArn = this.formatArn({
      service: "dynamodb",
      resource: "table",
      resourceName: tableName,
    });
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:Query",
          "dynamodb:UpdateItem",
          "dynamodb:DeleteItem",
        ],
        resources: [tableArn],
      }),
    );
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["dynamodb:Query"],
        resources: [`${tableArn}/index/GSI1`],
      }),
    );

    const objectArn = (bucket: string, prefix: string) =>
      this.formatArn({
        service: "s3",
        region: "",
        account: "",
        resource: bucket,
        resourceName: prefix,
      });
    // A saved version is only added and read. PutObject can overwrite, so the
    // api sends If-None-Match on every write.
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["s3:GetObject", "s3:PutObject"],
        resources: [objectArn(templatesBucket, "workspace/*")],
      }),
    );
    // The library is put there by the deploy. The api only shows it.
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [objectArn(templatesBucket, "library/*")],
      }),
    );
    // To sign a link to a preview, which expires after a day. Never renders/.
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [objectArn(filesBucket, "previews/*")],
      }),
    );
    // To sign 5-minute download links for issued files and class PDFs.
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [
          objectArn(filesBucket, "certs/*"),
          objectArn(filesBucket, "classes/*"),
        ],
      }),
    );
    // The render function by name, so this stack does not depend on its stack.
    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["lambda:InvokeFunction"],
        resources: [
          this.formatArn({
            service: "lambda",
            resource: "function",
            resourceName: renderFunction,
            arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          }),
        ],
      }),
    );

    handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["sqs:SendMessage"],
        resources: [this.formatArn({ service: "sqs", resource: issueQueue })],
      }),
    );

    // Imported, so the authorizer is created in this stack: the API's own
    // stack cannot depend on the user pool.
    const httpApi = apigwv2.HttpApi.fromHttpApiAttributes(this, "Api", {
      httpApiId: props.httpApiId,
    });
    const authorizer = new HttpJwtAuthorizer("Jwt", props.issuerUrl, {
      jwtAudience: [props.clientId],
      identitySource: ["$request.header.Authorization"],
    });

    // Every route goes through here, so none can skip the authorizer.
    const addRoute = (
      id: string,
      method: apigwv2.HttpMethod,
      path: string,
    ): apigwv2.HttpRoute =>
      new apigwv2.HttpRoute(this, id, {
        httpApi,
        routeKey: apigwv2.HttpRouteKey.with(path, method),
        integration: new HttpLambdaIntegration(`${id}Integration`, handler),
        authorizer,
        authorizationScopes: REQUIRED_SCOPES,
      });
    const { DELETE, GET, PATCH, POST, PUT } = apigwv2.HttpMethod;
    addRoute("GetMe", GET, "/api/me");
    addRoute("CreateWorkspace", POST, "/api/workspaces");
    addRoute("ListWorkspaces", GET, "/api/workspaces");
    addRoute("GetWorkspace", GET, "/api/workspaces/{workspaceId}");
    addRoute("ListMembers", GET, "/api/workspaces/{workspaceId}/members");
    const invites = "/api/workspaces/{workspaceId}/invites";
    addRoute("CreateInvite", POST, invites);
    addRoute("ListInvites", GET, invites);
    addRoute("RevokeInvite", DELETE, `${invites}/{inviteId}`);
    addRoute("AcceptInvite", POST, "/api/invites/accept");
    addRoute("ListLibrary", GET, "/api/library");
    const templates = "/api/workspaces/{workspaceId}/templates";
    const versions = `${templates}/{templateId}/versions`;
    addRoute("CreateTemplate", POST, templates);
    addRoute("CheckTemplate", POST, `${templates}/check`);
    addRoute("AddTemplateVersion", POST, versions);
    addRoute("ListTemplates", GET, templates);
    addRoute("GetTemplateVersion", GET, `${versions}/{version}`);
    addRoute("PreviewTemplate", POST, `${versions}/{version}/preview`);
    addRoute("GetLibraryTemplate", GET, "/api/library/{libraryId}");
    const classes = "/api/workspaces/{workspaceId}/classes";
    const students = `${classes}/{classId}/students`;
    addRoute("CreateClass", POST, classes);
    addRoute("ListClasses", GET, classes);
    addRoute("GetClass", GET, `${classes}/{classId}`);
    addRoute("IssueClass", POST, `${classes}/{classId}/issue`);
    const jobs = "/api/workspaces/{workspaceId}/issue-jobs";
    addRoute("GetIssueJob", GET, `${jobs}/{jobId}`);
    addRoute("GetDownloads", GET, `${jobs}/{jobId}/downloads`);
    addRoute("ListStudents", GET, students);
    addRoute("AddStudents", POST, students);
    addRoute("EditStudent", PATCH, `${students}/{studentId}`);
    addRoute("RemoveStudent", DELETE, `${students}/{studentId}`);
    const confirmation = `${students}/{studentId}/confirmation`;
    addRoute("ConfirmStudent", PUT, confirmation);
    addRoute("UnconfirmStudent", DELETE, confirmation);
  }
}
