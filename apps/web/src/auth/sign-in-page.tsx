interface SignInPageProps {
  failed: boolean;
  onSignIn: () => void;
}

export function SignInPage({ failed, onSignIn }: SignInPageProps) {
  return (
    <main className="sign-in">
      <section className="certificate" aria-labelledby="sign-in-title">
        <h1 id="sign-in-title">CertQR</h1>
        <p>Certificates for coding classes, checked by QR code.</p>
        {failed && (
          <p className="problem" role="alert">
            Sign-in did not finish. Check your connection and try again.
          </p>
        )}
        <button type="button" onClick={onSignIn}>
          Sign in with Google
        </button>
      </section>
    </main>
  );
}
