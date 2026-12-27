import { Link } from "react-router";
import { useLoad, type Api, type Loaded } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { LoadProblem } from "../forms.tsx";
import { readWorkspace } from "../templates/loaders.ts";
import { readClass } from "./loaders.ts";
import { StudentsSection } from "./students-section.tsx";

// The roles the API lets see children's names (workspaces/domain/policy.ts).
const SEES_NAMES = ["owner", "issuer"];

interface Loads {
  found: Loaded<unknown>;
  workspace: Loaded<unknown>;
  retryClass: () => void;
  retryWorkspace: () => void;
}

function Notices({ found, workspace, retryClass, retryWorkspace }: Loads) {
  if (found.state === "missing" || workspace.state === "missing") {
    return (
      <p className="problem" role="alert">
        This class is not available.
      </p>
    );
  }
  if (found.state === "failed") return <LoadProblem onRetry={retryClass} />;
  if (workspace.state === "failed") {
    return <LoadProblem onRetry={retryWorkspace} />;
  }
  return found.state === "loading" ? (
    <p role="status">Loading the class…</p>
  ) : null;
}

interface DetailProps {
  api: Api;
  path: string;
  role: string;
  teacherName: string;
  issueDate: string;
}

function Detail({ api, path, role, teacherName, issueDate }: DetailProps) {
  return (
    <>
      <p>
        Teacher: {teacherName}. Certificates are dated {issueDate}.
      </p>
      {SEES_NAMES.includes(role) ? (
        <StudentsSection api={api} path={`${path}/students`} />
      ) : (
        <p>Only issuers and owners can see and add students.</p>
      )}
    </>
  );
}

interface ClassPageProps {
  api: Api;
  session: SessionProps;
  workspaceId: string;
  classId: string;
}

export function ClassPage({
  api,
  session,
  workspaceId,
  classId,
}: ClassPageProps) {
  const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
  const path = `${base}/classes/${encodeURIComponent(classId)}`;
  const [workspace, retryWorkspace] = useLoad(api, base, readWorkspace);
  const [found, retryClass] = useLoad(api, path, readClass);
  const ready = found.state === "ready" ? found.data : null;
  const role = workspace.state === "ready" ? workspace.data.role : null;

  return (
    <Page title={ready?.name ?? "Class"} session={session}>
      <p>
        <Link to={`${base}/classes`}>All classes</Link>
      </p>
      <Notices {...{ found, workspace, retryClass, retryWorkspace }} />
      {ready && role !== null && (
        <Detail
          api={api}
          path={path}
          role={role}
          teacherName={ready.teacherName}
          issueDate={ready.issueDate}
        />
      )}
    </Page>
  );
}
