import type { UserManager } from "oidc-client-ts";
import { useState, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { SignInPage } from "./auth/sign-in-page.tsx";
import { useUser } from "./auth/use-user.ts";
import { signIn, signOut } from "./auth/user-manager.ts";
import { InvitePage } from "./invites/invite-page.tsx";
import { pendingInvite } from "./invites/pending-invite.ts";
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

export function App({ manager, signInFailed }: AppProps) {
  const user = useUser(manager);
  const [failed, setFailed] = useState({
    signIn: signInFailed,
    signOut: false,
  });

  // Runs a redirect and shows a message if the browser never leaves.
  function leave(action: "signIn" | "signOut", redirect: Promise<void>): void {
    setFailed({ signIn: false, signOut: false });
    redirect.catch((error: unknown) => {
      console.error(`${action} failed`, error);
      setFailed((current) => ({ ...current, [action]: true }));
    });
  }

  if (user === undefined) return <p role="status">Loading…</p>;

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
        element={
          user ? (
            <InvitePage
              email={user.profile.email}
              accessToken={user.access_token}
              signOutFailed={failed.signOut}
              onSignOut={() => leave("signOut", signOut(manager))}
            />
          ) : (
            <Navigate to="/sign-in" replace />
          )
        }
      />
      <Route
        path="/workspaces"
        element={
          user ? (
            <ResumeInvite>
              <WorkspacesPage
                email={user.profile.email}
                signOutFailed={failed.signOut}
                onSignOut={() => leave("signOut", signOut(manager))}
              />
            </ResumeInvite>
          ) : (
            <Navigate to="/sign-in" replace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/workspaces" replace />} />
    </Routes>
  );
}
