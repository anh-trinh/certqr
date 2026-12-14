import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { httpHandler } from "./http/http-handler.ts";
import { logger } from "./http/logger.ts";
import { router } from "./http/router.ts";
import { getMe } from "./identity/me.ts";
import { dynamoS3Templates } from "./templates/adapters/dynamo-s3-templates.ts";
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
const client = new DynamoDBClient({});
const memberships = dynamoWorkspaces(client, table);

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
    templates: dynamoS3Templates(
      client,
      table,
      new S3Client({}),
      bucket,
      randomUUID,
    ),
    memberships,
    logger,
    newId: randomUUID,
    now: () => new Date(),
  }),
};

export const handler = httpHandler(router(routes));
