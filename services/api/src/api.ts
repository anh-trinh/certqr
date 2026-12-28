import { randomBytes, randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { SQSClient } from "@aws-sdk/client-sqs";
import { dynamoClasses } from "./classes/adapters/dynamo-classes.ts";
import { dynamoIssue } from "./classes/adapters/dynamo-issue.ts";
import { s3Downloads } from "./classes/adapters/s3-downloads.ts";
import { sqsQueue } from "./classes/adapters/sqs-queue.ts";
import { certificateId } from "./classes/domain/certificate-id.ts";
import { issueRoutes } from "./classes/issue-routes.ts";
import { classRoutes } from "./classes/routes.ts";
import { httpHandler } from "./http/http-handler.ts";
import { logger } from "./http/logger.ts";
import { router } from "./http/router.ts";
import { getMe } from "./identity/me.ts";
import { dynamoS3Templates } from "./templates/adapters/dynamo-s3-templates.ts";
import {
  lambdaRenderer,
  s3Library,
  s3Links,
} from "./templates/adapters/preview-adapters.ts";
import { templateRoutes } from "./templates/routes.ts";
import { dynamoInvites } from "./workspaces/adapters/dynamo-invites.ts";
import { dynamoWorkspaces } from "./workspaces/adapters/dynamo-workspaces.ts";
import { newToken } from "./workspaces/domain/invite.ts";
import { workspaceRoutes } from "./workspaces/routes.ts";

const table = process.env["TABLE_NAME"];
if (!table) throw new Error("TABLE_NAME is not set");
const appUrl = process.env["APP_URL"];
if (!appUrl) throw new Error("APP_URL is not set");
const bucket = process.env["TEMPLATES_BUCKET"];
if (!bucket) throw new Error("TEMPLATES_BUCKET is not set");
const filesBucket = process.env["FILES_BUCKET"];
if (!filesBucket) throw new Error("FILES_BUCKET is not set");
const renderFunction = process.env["RENDER_FUNCTION"];
if (!renderFunction) throw new Error("RENDER_FUNCTION is not set");
const issueQueueUrl = process.env["ISSUE_QUEUE_URL"];
if (!issueQueueUrl) throw new Error("ISSUE_QUEUE_URL is not set");
const client = new DynamoDBClient({});
const s3 = new S3Client({});
const memberships = dynamoWorkspaces(client, table);
const templateRepository = dynamoS3Templates(
  client,
  table,
  s3,
  bucket,
  randomUUID,
);

// Exported so the CDK test can compare these keys with the gateway's routes.
export const routes = {
  "GET /api/me": getMe,
  ...workspaceRoutes({
    repository: memberships,
    invites: dynamoInvites(client, table),
    me: getMe,
    logger,
    newId: randomUUID,
    newToken: () => newToken(),
    now: () => new Date(),
    appUrl,
  }),
  ...templateRoutes({
    templates: templateRepository,
    renderer: lambdaRenderer(new LambdaClient({}), renderFunction),
    links: s3Links(s3, filesBucket),
    library: s3Library(s3, bucket),
    memberships,
    logger,
    newId: randomUUID,
    now: () => new Date(),
  }),
  ...classRoutes({
    classes: dynamoClasses(client, table),
    templates: templateRepository,
    memberships,
    logger,
    newId: randomUUID,
    now: () => new Date(),
  }),
  ...issueRoutes({
    classes: dynamoClasses(client, table),
    issues: dynamoIssue(client, table),
    queue: sqsQueue(new SQSClient({}), issueQueueUrl),
    link: s3Downloads(s3, filesBucket),
    memberships,
    logger,
    newId: randomUUID,
    newCertificateId: () => certificateId(randomBytes(16)),
    now: () => new Date(),
  }),
};

export const handler = httpHandler(router(routes));
