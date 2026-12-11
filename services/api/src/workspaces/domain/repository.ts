import type { Invite, StoredInvite } from "./invite.ts";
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

export interface InviteRepository {
  create(invite: Invite): Promise<void>;
  find(id: string): Promise<StoredInvite | undefined>;
  listPending(workspaceId: string, nowSeconds: number): Promise<Invite[]>;
  // Rejects with not-found unless it is a pending invite of the workspace.
  revoke(workspaceId: string, id: string, at: Date): Promise<void>;
  // Uses the invite and adds the member together, or rejects with not-found.
  accept(invite: Invite, member: Membership, at: Date): Promise<void>;
}
