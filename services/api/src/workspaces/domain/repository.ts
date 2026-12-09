import type { Membership } from "./workspace.ts";

export interface MembershipReader {
  findMembership(
    workspaceId: string,
    sub: string,
  ): Promise<Membership | undefined>;
}
