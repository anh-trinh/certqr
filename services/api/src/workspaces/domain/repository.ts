import type { Membership, Workspace } from "./workspace.ts";

export interface MembershipReader {
  findMembership(
    workspaceId: string,
    sub: string,
  ): Promise<Membership | undefined>;
}

export interface WorkspaceRepository extends MembershipReader {
  // Rejects with a conflict when the owner already has the most they may own.
  create(workspace: Workspace, owner: Membership): Promise<void>;
  findWorkspace(workspaceId: string): Promise<Workspace | undefined>;
  listMembershipsOf(sub: string): Promise<Membership[]>;
  listMembers(workspaceId: string): Promise<Membership[]>;
}
