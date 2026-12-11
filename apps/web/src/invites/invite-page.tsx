import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import type { Api } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { SOMETHING_WRONG } from "../forms.tsx";
import {
  acceptInvite,
  captureInvite,
  forgetInvite,
  pendingInvite,
} from "./pending-invite.ts";

interface InvitePageProps {
  api: Api;
  session: SessionProps;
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
    const result = await acceptInvite(props.api, invite);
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
    <Page title="Join a workspace" session={props.session}>
      {step === "accepted" ? (
        <p role="status">You joined the workspace.</p>
      ) : (
        <p>You can accept only with the email address that was invited.</p>
      )}
      {step === "refused" && (
        <p className="problem" role="alert">
          This invite cannot be accepted. Sign out and sign in with the invited
          email, or ask the owner for a new link.
        </p>
      )}
      {step === "failed" && (
        <p className="problem" role="alert">
          {SOMETHING_WRONG}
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
    </Page>
  );
}
