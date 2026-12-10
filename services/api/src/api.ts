import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { httpHandler } from "./http/http-handler.ts";
import { logger } from "./http/logger.ts";
import { router } from "./http/router.ts";
import { getMe } from "./identity/me.ts";
import { dynamoWorkspaces } from "./workspaces/adapters/dynamo-workspaces.ts";
import { workspaceRoutes } from "./workspaces/routes.ts";

const table = process.env["TABLE_NAME"];
if (!table) throw new Error("TABLE_NAME is not set");

// Exported so the CDK test can compare these keys with the gateway's routes.
export const routes = {
  "GET /api/me": getMe,
  ...workspaceRoutes({
    repository: dynamoWorkspaces(new DynamoDBClient({}), table),
    me: getMe,
    logger,
    newId: randomUUID,
    now: () => new Date(),
  }),
};

export const handler = httpHandler(router(routes));
