import { Masthead } from "../auth/masthead.tsx";

interface WorkspacesPageProps {
  email: string | undefined;
  signOutFailed: boolean;
  onSignOut: () => void;
}

export function WorkspacesPage(props: WorkspacesPageProps) {
  return (
    <>
      <Masthead email={props.email} onSignOut={props.onSignOut} />
      <main className="page">
        {props.signOutFailed && (
          <p className="problem" role="alert">
            Sign-out did not finish. You are still signed in. Try again.
          </p>
        )}
        <h1>Your workspaces</h1>
        <p>You do not have a workspace yet.</p>
      </main>
    </>
  );
}
