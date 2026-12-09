import type { Logger } from "@aws-lambda-powertools/logger";
import type { ApiEvent } from "../http/http-handler.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { can, type Action } from "./domain/policy.ts";
import type { MembershipReader } from "./domain/repository.ts";
import type { Membership } from "./domain/workspace.ts";

const WORKSPACE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The caller chooses this text, so the log keeps no more than an ID needs.
const TARGET_LOG_LIMIT = 64;

export type Guard = (event: ApiEvent, action: Action) => Promise<Membership>;

export function callerSub(event: ApiEvent): string {
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  if (typeof sub !== "string" || sub === "") {
    throw new DomainError("unauthenticated");
  }
  return sub;
}

// A non-member gets not-found, never forbidden, so nobody can learn which
// workspace IDs exist (T02, US-11).
export function workspaceGuard(
  memberships: MembershipReader,
  logger: Logger,
): Guard {
  return async (event, action) => {
    const sub = callerSub(event);
    const target = event.pathParameters?.["workspaceId"] ?? "";
    const membership = WORKSPACE_ID.test(target)
      ? await memberships.findMembership(target, sub)
      : undefined;
    if (membership && can(membership.role, action)) return membership;

    logger.warn("access_denied", {
      sub,
      target: target.slice(0, TARGET_LOG_LIMIT),
      action,
      correlationId: event.requestContext.requestId,
    });
    throw new DomainError(membership ? "forbidden" : "not-found");
  };
}
