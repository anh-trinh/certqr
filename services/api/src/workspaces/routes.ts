import type { Logger } from "@aws-lambda-powertools/logger";
import { Created, type ApiEvent, type Route } from "../http/http-handler.ts";
import { jsonBody } from "../http/json-body.ts";
import type { Me } from "../identity/me.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { callerSub, workspaceGuard } from "./access.ts";
import type { WorkspaceRepository } from "./domain/repository.ts";
import { parseNewWorkspace } from "./domain/workspace.ts";

export interface WorkspaceDependencies {
  repository: WorkspaceRepository;
  me: (event: ApiEvent) => Promise<Me>;
  logger: Logger;
  newId: () => string;
  now: () => Date;
}

// A route with {workspaceId} calls the guard before it reads or writes. The
// other two have no workspace yet and act only on the caller's own sub.
export function workspaceRoutes({
  repository,
  me,
  logger,
  newId,
  now,
}: WorkspaceDependencies): Record<string, Route> {
  const guard = workspaceGuard(repository, logger);

  const create: Route = async (event) => {
    const sub = callerSub(event);
    const { name } = parseNewWorkspace(jsonBody(event));
    const { email } = await me(event);
    const workspace = { id: newId(), name, createdAt: now().toISOString() };
    await repository.create(workspace, {
      workspaceId: workspace.id,
      sub,
      email,
      role: "owner",
    });
    return new Created({ id: workspace.id });
  };

  const listMine: Route = async (event) => {
    const mine = await repository.listMembershipsOf(callerSub(event));
    // shortcut: one read per workspace, use BatchGetItem if users join many.
    const items = await Promise.all(
      mine.map(async ({ workspaceId, role }) => {
        const found = await repository.findWorkspace(workspaceId);
        return found ? [{ id: found.id, name: found.name, role }] : [];
      }),
    );
    return { items: items.flat() };
  };

  const readOne: Route = async (event) => {
    const { workspaceId, role } = await guard(event, "workspace:read");
    const found = await repository.findWorkspace(workspaceId);
    if (!found) throw new DomainError("not-found");
    return { ...found, role };
  };

  const listMembers: Route = async (event) => {
    const { workspaceId } = await guard(event, "members:list");
    const members = await repository.listMembers(workspaceId);
    return {
      items: members.map(({ sub, email, role }) => ({ sub, email, role })),
    };
  };

  return {
    "POST /api/workspaces": create,
    "GET /api/workspaces": listMine,
    "GET /api/workspaces/{workspaceId}": readOne,
    "GET /api/workspaces/{workspaceId}/members": listMembers,
  };
}
