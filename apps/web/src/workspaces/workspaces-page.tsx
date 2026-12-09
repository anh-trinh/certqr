interface WorkspacesPageProps {
  email: string | undefined;
  signOutFailed: boolean;
  onSignOut: () => void;
}

export function WorkspacesPage(props: WorkspacesPageProps) {
  return (
    <>
      <header className="masthead">
        <span className="brand">CertQR</span>
        <span className="account">{props.email}</span>
        <button type="button" className="quiet" onClick={props.onSignOut}>
          Sign out
        </button>
      </header>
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
