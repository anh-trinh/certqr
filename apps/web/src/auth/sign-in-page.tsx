import { useEffect } from "react";

interface SignInPageProps {
  failed: boolean;
  signOutFailed: boolean;
  onSignIn: () => void;
}

export function SignInPage(props: SignInPageProps) {
  const { failed, signOutFailed, onSignIn } = props;
  useEffect(() => {
    document.title = "Sign in - CertQR";
  }, []);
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
        {signOutFailed && (
          <p className="problem" role="alert">
            Sign-out did not finish. On a shared computer, sign in and sign out
            again before you leave.
          </p>
        )}
        <button type="button" onClick={onSignIn}>
          Sign in with Google
        </button>
      </section>
    </main>
  );
}
