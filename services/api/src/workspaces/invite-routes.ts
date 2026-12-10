import type { Logger } from "@aws-lambda-powertools/logger";
import {
  Created,
  NoContent,
  type ApiEvent,
  type Route,
} from "../http/http-handler.ts";
import { jsonBody } from "../http/json-body.ts";
import type { Me } from "../identity/me.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { callerSub, type Guard } from "./access.ts";
import {
  canAccept,
  hashToken,
  INVITE_LIFETIME_SECONDS,
  MAX_PENDING_INVITES,
  parseAcceptToken,
  parseNewInvite,
} from "./domain/invite.ts";
import type { InviteRepository } from "./domain/repository.ts";

const INVITE_ID = /^[0-9a-f]{64}$/;

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

export interface InviteDependencies {
  invites: InviteRepository;
  me: (event: ApiEvent) => Promise<Me>;
  logger: Logger;
  newToken: () => string;
  now: () => Date;
  // Where the web app is served, for the invite link.
  appUrl: string;
}

export function inviteRoutes(
  { invites, me, logger, newToken, now, appUrl }: InviteDependencies,
  guard: Guard,
): Record<string, Route> {
  const create: Route = async (event) => {
    const { workspaceId } = await guard(event, "invites:create");
    const { email, role } = parseNewInvite(jsonBody(event));
    const nowSeconds = seconds(now());
    // shortcut: count then write, so parallel requests can pass the limit; keep
    // a counter item if it must be exact.
    const pending = await invites.listPending(workspaceId, nowSeconds);
    if (pending.length >= MAX_PENDING_INVITES) {
      throw new DomainError("conflict");
    }
    const token = newToken();
    const id = hashToken(token);
    await invites.create({
      id,
      workspaceId,
      email,
      role,
      expiresAt: nowSeconds + INVITE_LIFETIME_SECONDS,
    });
    // A fragment is never sent to a server, so the token stays out of its logs.
    return new Created({ id, link: `${appUrl}/invite#token=${token}` });
  };

  const list: Route = async (event) => {
    const { workspaceId } = await guard(event, "invites:list");
    const pending = await invites.listPending(workspaceId, seconds(now()));
    return {
      items: pending.map(({ id, email, role, expiresAt }) => ({
        id,
        email,
        role,
        expiresAt: new Date(expiresAt * 1000).toISOString(),
      })),
    };
  };

  const revoke: Route = async (event) => {
    const { workspaceId } = await guard(event, "invites:revoke");
    const id = event.pathParameters?.["inviteId"] ?? "";
    if (!INVITE_ID.test(id)) throw new DomainError("not-found");
    await invites.revoke(workspaceId, id, now());
    return new NoContent();
  };

  // Every refusal is the same not-found, so the answer tells nothing (T04).
  const accept: Route = async (event) => {
    const sub = callerSub(event);
    const token = parseAcceptToken(jsonBody(event));
    const at = now();
    try {
      const invite = await invites.find(hashToken(token));
      const caller = invite && (await me(event));
      if (!invite || !caller || !canAccept(invite, caller, seconds(at))) {
        throw new DomainError("not-found");
      }
      const { workspaceId, role } = invite;
      await invites.accept(
        invite,
        { workspaceId, sub, email: caller.email, role },
        at,
      );
    } catch (error) {
      if (error instanceof DomainError && error.kind === "not-found") {
        logger.warn("invite_refused", {
          sub,
          correlationId: event.requestContext.requestId,
        });
      }
      throw error;
    }
    return new NoContent();
  };

  return {
    "POST /api/workspaces/{workspaceId}/invites": create,
    "GET /api/workspaces/{workspaceId}/invites": list,
    "DELETE /api/workspaces/{workspaceId}/invites/{inviteId}": revoke,
    "POST /api/invites/accept": accept,
  };
}
