export const ROLES = ["owner", "editor", "issuer", "viewer"] as const;

export type Role = (typeof ROLES)[number];

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
}

export interface Membership {
  workspaceId: string;
  sub: string;
  email: string;
  role: Role;
}
