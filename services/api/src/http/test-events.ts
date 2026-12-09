import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  Context,
} from "aws-lambda";

export const FAKE_TOKEN = "Bearer eyJfake.token.value";
export const FAKE_BODY = '{"givenName":"Zed"}';

interface EventOptions {
  sub?: string;
  headers?: Record<string, string>;
  pathParameters?: Record<string, string>;
  body?: string;
}

// Only the fields the adapter and routes read; the rest of the event is noise.
export function eventFor(
  routeKey: string,
  {
    sub = "sub-123",
    headers = { authorization: FAKE_TOKEN },
    pathParameters,
    body = FAKE_BODY,
  }: EventOptions = {},
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey,
    headers,
    pathParameters,
    body,
    requestContext: {
      requestId: "req-abc",
      authorizer: { jwt: { claims: { sub }, scopes: ["openid"] } },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

export const fakeContext = {
  awsRequestId: "lambda-req-1",
  functionName: "certqr-test-api",
  functionVersion: "$LATEST",
  invokedFunctionArn: "arn:aws:lambda:ap-southeast-2:000000000000:function:t",
  memoryLimitInMB: "512",
} as unknown as Context;
