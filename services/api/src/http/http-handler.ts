import type { Logger } from "@aws-lambda-powertools/logger";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
  Context,
} from "aws-lambda";
import { DomainError, type DomainErrorKind } from "../shared/domain/errors.ts";
import { logger as defaultLogger } from "./logger.ts";

export type ApiEvent = APIGatewayProxyEventV2WithJWTAuthorizer;
export type Route = (event: ApiEvent) => Promise<unknown>;

// A route returns this to answer 201 instead of 200.
export class Created {
  readonly body: unknown;

  constructor(body: unknown) {
    this.body = body;
  }
}

// A route returns this to answer 204.
export class NoContent {}

interface ErrorResponse {
  status: number;
  code: string;
  message: string;
}

// Fixed text: an error's own message may hold data and is never sent.
const BY_KIND: Record<DomainErrorKind, ErrorResponse> = {
  invalid: {
    status: 400,
    code: "invalid_input",
    message: "The request is not valid.",
  },
  unauthenticated: {
    status: 401,
    code: "unauthenticated",
    message: "Sign in again.",
  },
  forbidden: {
    status: 403,
    code: "forbidden",
    message: "You are not allowed to do this.",
  },
  "not-found": { status: 404, code: "not_found", message: "Not found." },
  conflict: {
    status: 409,
    code: "conflict",
    message: "The request conflicts with the current state.",
  },
  "too-large": {
    status: 413,
    code: "too_large",
    message: "The request is too large.",
  },
};

const INTERNAL: ErrorResponse = {
  status: 500,
  code: "internal_error",
  message: "Something went wrong.",
};

// Called outside the try, so it must not throw: a route added without the
// authorizer has no jwt object, and the request should still get our 500 body.
function subOf(event: ApiEvent): string | undefined {
  const { authorizer } = event.requestContext as {
    authorizer?: { jwt?: { claims?: Record<string, unknown> } };
  };
  const sub = authorizer?.jwt?.claims?.["sub"];
  return typeof sub === "string" ? sub : undefined;
}

export function httpHandler(
  route: Route,
  logger: Logger = defaultLogger,
  now: () => number = () => performance.now(),
) {
  return async (
    event: ApiEvent,
    context: Context,
  ): Promise<APIGatewayProxyStructuredResultV2> => {
    const started = now();
    const correlationId = event.requestContext.requestId;
    logger.addContext(context);

    let status = 200;
    let payload: unknown;
    let errorName: string | undefined;
    try {
      payload = await route(event);
      if (payload instanceof Created) {
        status = 201;
        payload = payload.body;
      } else if (payload instanceof NoContent) {
        status = 204;
      }
    } catch (error) {
      const failure =
        error instanceof DomainError ? BY_KIND[error.kind] : INTERNAL;
      status = failure.status;
      payload = {
        error: {
          code: failure.code,
          message: failure.message,
          correlationId,
        },
      };
      // The class name only: never the message or the stack.
      if (failure === INTERNAL) {
        errorName = error instanceof Error ? error.name : typeof error;
      }
    }

    logger.info("request", {
      route: event.routeKey,
      status,
      latencyMs: Math.round(now() - started),
      correlationId,
      sub: subOf(event),
      ...(errorName === undefined ? {} : { errorName }),
    });

    if (status === 204) {
      return { statusCode: status, headers: { "cache-control": "no-store" } };
    }
    return {
      statusCode: status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: JSON.stringify(payload),
    };
  };
}
