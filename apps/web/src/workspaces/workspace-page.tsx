import { Link } from "react-router";
import { hasStrings, listOf, useLoad, type Api } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { LoadProblem } from "../forms.tsx";
import { InviteForm } from "./invite-form.tsx";

const readWorkspace = (data: unknown) =>
  hasStrings(data, "name", "role") ? data : null;
const readMembers = (data: unknown) => listOf(data, "sub", "email", "role");

function Members({ api, path }: { api: Api; path: string }) {
  const [members, retry] = useLoad(api, path, readMembers);

  if (members.state === "loading") {
    return <p role="status">Loading members…</p>;
  }
  if (members.state !== "ready") return <LoadProblem onRetry={retry} />;
  if (members.data.length === 0) return <p>No members yet.</p>;
  return (
    <table className="register">
      <caption>Members</caption>
      <thead>
        <tr>
          <th scope="col">Email</th>
          <th scope="col">Role</th>
        </tr>
      </thead>
      <tbody>
        {members.data.map((member) => (
          <tr key={member.sub}>
            <td>{member.email}</td>
            <td>{member.role}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface WorkspacePageProps {
  api: Api;
  session: SessionProps;
  workspaceId: string;
}

export function WorkspacePage(props: WorkspacePageProps) {
  const path = `/workspaces/${encodeURIComponent(props.workspaceId)}`;
  const [workspace, retry] = useLoad(props.api, path, readWorkspace);
  const ready = workspace.state === "ready" ? workspace.data : null;

  return (
    <Page title={ready?.name ?? "Workspace"} session={props.session}>
      <p>
        <Link to="/workspaces">All workspaces</Link>
      </p>
      {workspace.state === "loading" && (
        <p role="status">Loading the workspace…</p>
      )}
      {workspace.state === "missing" && (
        <p className="problem" role="alert">
          This workspace is not available.
        </p>
      )}
      {workspace.state === "failed" && <LoadProblem onRetry={retry} />}
      {ready && (
        <>
          <p>Your role: {ready.role}</p>
          <p>
            <Link to={`${path}/templates`}>Templates</Link>
          </p>
          <p>
            <Link to={`${path}/classes`}>Classes</Link>
          </p>
          <Members api={props.api} path={`${path}/members`} />
          {ready.role === "owner" && (
            <InviteForm api={props.api} path={`${path}/invites`} />
          )}
        </>
      )}
    </Page>
  );
}
