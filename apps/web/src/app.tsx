import type { UserManager } from "oidc-client-ts";
import { useState } from "react";
import { Navigate, Route, Routes } from "react-router";
import { SignInPage } from "./auth/sign-in-page.tsx";
import { useUser } from "./auth/use-user.ts";
import { signIn, signOut } from "./auth/user-manager.ts";
import { WorkspacesPage } from "./workspaces/workspaces-page.tsx";

interface AppProps {
  manager: UserManager;
  signInFailed: boolean;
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
        path="/workspaces"
        element={
          user ? (
            <WorkspacesPage
              email={user.profile.email}
              signOutFailed={failed.signOut}
              onSignOut={() => leave("signOut", signOut(manager))}
            />
          ) : (
            <Navigate to="/sign-in" replace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/workspaces" replace />} />
    </Routes>
  );
}
