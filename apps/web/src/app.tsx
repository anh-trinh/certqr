import type { UserManager } from "oidc-client-ts";
import { useMemo, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useParams } from "react-router";
import { createApi, type Api } from "./api.ts";
import type { SessionProps } from "./auth/page.tsx";
import { SignInPage } from "./auth/sign-in-page.tsx";
import { useUser } from "./auth/use-user.ts";
import { signIn, signOut } from "./auth/user-manager.ts";
import { ClassesPage } from "./classes/classes-page.tsx";
import { ClassPage } from "./classes/class-page.tsx";
import { InvitePage } from "./invites/invite-page.tsx";
import { pendingInvite } from "./invites/pending-invite.ts";
import { TemplatesPage } from "./templates/templates-page.tsx";
import { WorkspacePage } from "./workspaces/workspace-page.tsx";
import { WorkspacesPage } from "./workspaces/workspaces-page.tsx";

interface AppProps {
  manager: UserManager;
  signInFailed: boolean;
}

// Signing in returns to the start page, so an invite resumes here. A component,
// so storage is read when the route renders: App does not render again on
// navigation, and a stale answer would bounce between the two pages for ever.
function ResumeInvite({ children }: { children: ReactNode }) {
  return pendingInvite() ? <Navigate to="/invite" replace /> : children;
}

// Keyed, so one workspace never shows another's state.
function WorkspaceRoute(props: { api: Api; session: SessionProps }) {
  const { workspaceId = "" } = useParams();
  return (
    <WorkspacePage key={workspaceId} workspaceId={workspaceId} {...props} />
  );
}

function TemplatesRoute(props: { api: Api; session: SessionProps }) {
  const { workspaceId = "" } = useParams();
  return (
    <TemplatesPage key={workspaceId} workspaceId={workspaceId} {...props} />
  );
}

function ClassesRoute(props: { api: Api; session: SessionProps }) {
  const { workspaceId = "" } = useParams();
  return <ClassesPage key={workspaceId} workspaceId={workspaceId} {...props} />;
}

function ClassRoute(props: { api: Api; session: SessionProps }) {
  const { workspaceId = "", classId = "" } = useParams();
  return (
    <ClassPage
      key={`${workspaceId}/${classId}`}
      workspaceId={workspaceId}
      classId={classId}
      {...props}
    />
  );
}

export function App({ manager, signInFailed }: AppProps) {
  const user = useUser(manager);
  const [failed, setFailed] = useState({
    signIn: signInFailed,
    signOut: false,
  });
  const token = user?.access_token;
  const api = useMemo(
    () =>
      token ? createApi(token, () => void manager.removeUser()) : undefined,
    [token, manager],
  );

  // Runs a redirect and shows a message if the browser never leaves.
  function leave(action: "signIn" | "signOut", redirect: Promise<void>): void {
    setFailed({ signIn: false, signOut: false });
    redirect.catch((error: unknown) => {
      console.error(`${action} failed`, error);
      setFailed((current) => ({ ...current, [action]: true }));
    });
  }

  if (user === undefined) return <p role="status">Loading…</p>;

  const session: SessionProps = {
    email: user?.profile.email,
    signOutFailed: failed.signOut,
    onSignOut: () => leave("signOut", signOut(manager)),
  };
  const guard = (page: (api: Api) => ReactNode) =>
    api ? page(api) : <Navigate to="/sign-in" replace />;

  return (
    <Routes>
      <Route
        path="/sign-in"
        element={
          user ? (
            <Navigate to="/workspaces" replace />
          ) : (
            <SignInPage
              failed={failed.signIn}
              signOutFailed={failed.signOut}
              onSignIn={() => leave("signIn", signIn(manager))}
            />
          )
        }
      />
      <Route
        path="/invite"
        element={guard((api) => (
          <InvitePage api={api} session={session} />
        ))}
      />
      <Route
        path="/workspaces"
        element={guard((api) => (
          <ResumeInvite>
            <WorkspacesPage api={api} session={session} />
          </ResumeInvite>
        ))}
      />
      <Route
        path="/workspaces/:workspaceId"
        element={guard((api) => (
          <ResumeInvite>
            <WorkspaceRoute api={api} session={session} />
          </ResumeInvite>
        ))}
      />
      <Route
        path="/workspaces/:workspaceId/templates"
        element={guard((api) => (
          <TemplatesRoute api={api} session={session} />
        ))}
      />
      <Route
        path="/workspaces/:workspaceId/classes"
        element={guard((api) => (
          <ClassesRoute api={api} session={session} />
        ))}
      />
      <Route
        path="/workspaces/:workspaceId/classes/:classId"
        element={guard((api) => (
          <ClassRoute api={api} session={session} />
        ))}
      />
      <Route path="*" element={<Navigate to="/workspaces" replace />} />
    </Routes>
  );
}
