// An invite waits in sessionStorage, because signing in leaves the page. The
// token alone opens nothing: only the invited, verified email can accept it.
const KEY = "certqr.invite";
const TOKEN = /^[A-Za-z0-9_-]{1,128}$/;

export function captureInvite(
  location: Pick<Location, "pathname" | "hash">,
  history: Pick<History, "replaceState">,
): void {
  if (location.pathname !== "/invite" || !location.hash) return;
  const token = new URLSearchParams(location.hash.slice(1)).get("token");
  if (token && TOKEN.test(token)) window.sessionStorage.setItem(KEY, token);
  // The token must not stay in the address bar or history.
  history.replaceState(null, "", "/invite");
}

export function pendingInvite(): string | null {
  return window.sessionStorage.getItem(KEY);
}

export function forgetInvite(): void {
  window.sessionStorage.removeItem(KEY);
}

export async function acceptInvite(
  accessToken: string,
  token: string,
): Promise<"accepted" | "refused" | "failed"> {
  try {
    const response = await fetch("/api/invites/accept", {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ token }),
    });
    if (response.status === 204) return "accepted";
    // The API answers every refusal the same way.
    if (response.status === 404) return "refused";
    console.error("Accepting the invite failed", response.status);
  } catch (error) {
    console.error("Accepting the invite failed", error);
  }
  return "failed";
}
