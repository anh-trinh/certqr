import { UserManager } from "oidc-client-ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./app.tsx";
import { completeSignIn, userManagerSettings } from "./auth/user-manager.ts";
import { loadConfig } from "./config.ts";
import { captureInvite } from "./invites/pending-invite.ts";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);

try {
  // Before sign-in can leave the page.
  captureInvite(window.location, window.history);
  const config = await loadConfig();
  const manager = new UserManager(
    userManagerSettings(config, window.location.origin),
  );
  // Before the first render: StrictMode would run an effect twice.
  const result = await completeSignIn(manager, window.location.href);
  // The code and state must not stay in the address bar or history.
  if (result !== "none") window.history.replaceState(null, "", "/");
  root.render(
    <StrictMode>
      <BrowserRouter>
        <App manager={manager} signInFailed={result === "failed"} />
      </BrowserRouter>
    </StrictMode>,
  );
} catch (error) {
  console.error("CertQR could not start", error);
  root.render(
    <p role="alert">CertQR could not start. Reload the page to try again.</p>,
  );
}
