import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { Masthead } from "../auth/masthead.tsx";
import {
  acceptInvite,
  captureInvite,
  forgetInvite,
  pendingInvite,
} from "./pending-invite.ts";

interface InvitePageProps {
  email: string | undefined;
  accessToken: string;
  signOutFailed: boolean;
  onSignOut: () => void;
}

type Step = "ready" | "sending" | "accepted" | "refused" | "failed";

export function InvitePage(props: InvitePageProps) {
  const [token, setToken] = useState(pendingInvite);
  const [step, setStep] = useState<Step>("ready");
  const navigate = useNavigate();

  // A second link opened here changes only the fragment: nothing reloads.
  useEffect(() => {
    function takeNewLink(): void {
      captureInvite(window.location, window.history);
      setToken(pendingInvite());
      setStep("ready");
    }
    window.addEventListener("hashchange", takeNewLink);
    return () => window.removeEventListener("hashchange", takeNewLink);
  }, []);

  if (!token) return <Navigate to="/workspaces" replace />;

  // A click, never an effect: the token works once.
  async function accept(invite: string): Promise<void> {
    setStep("sending");
    const result = await acceptInvite(props.accessToken, invite);
    // A newer link replaced this one: its state must stay.
    if (pendingInvite() !== invite) return;
    if (result === "accepted") forgetInvite();
    setStep(result);
  }

  function leave(): void {
    forgetInvite();
    void navigate("/workspaces", { replace: true });
  }

  return (
    <>
      <Masthead email={props.email} onSignOut={props.onSignOut} />
      <main className="page">
        {props.signOutFailed && (
          <p className="problem" role="alert">
            Sign-out did not finish. You are still signed in. Try again.
          </p>
        )}
        <h1>Join a workspace</h1>
        {step === "accepted" ? (
          <p role="status">You joined the workspace.</p>
        ) : (
          <p>You can accept only with the email address that was invited.</p>
        )}
        {step === "refused" && (
          <p className="problem" role="alert">
            This invite cannot be accepted. Sign out and sign in with the
            invited email, or ask the owner for a new link.
          </p>
        )}
        {step === "failed" && (
          <p className="problem" role="alert">
            Something went wrong. Try again.
          </p>
        )}
        {step !== "accepted" && step !== "refused" && (
          <button
            type="button"
            disabled={step === "sending"}
            onClick={() => void accept(token)}
          >
            Accept invite
          </button>
        )}{" "}
        <button type="button" className="quiet" onClick={leave}>
          Go to your workspaces
        </button>
      </main>
    </>
  );
}
