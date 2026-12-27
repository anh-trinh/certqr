import { useEffect, useState } from "react";
import { CONSENT_VERSION } from "../../../../services/api/src/classes/domain/issue.ts";
import { hasStrings, type Api } from "../api.ts";
import { SOMETHING_WRONG } from "../forms.tsx";

const POLL_MS = 3000;

interface Counts {
  total: number;
  pending: number;
  done: number;
  failed: number;
}

const isCounts = (data: unknown): data is Counts =>
  ["total", "pending", "done", "failed"].every(
    (key) =>
      typeof (data as Record<string, unknown> | null)?.[key] === "number",
  );

function summary({ total, done, failed }: Counts): string {
  const ready = `${String(done)} of ${String(total)} certificates ready.`;
  return failed > 0 ? `${ready} ${String(failed)} failed.` : ready;
}

// Asks again only after the last answer, until nothing is pending.
function useProgress(api: Api, url: string): string {
  const [text, setText] = useState("");

  useEffect(() => {
    if (!url) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll(): Promise<void> {
      const { status, data } = await api(url);
      if (stale) return;
      const counts = status === 200 && isCounts(data) ? data : null;
      setText(
        counts ? summary(counts) : "Could not check progress. Trying again.",
      );
      if (counts?.pending !== 0) timer = setTimeout(() => void poll(), POLL_MS);
    }
    void poll();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [api, url]);

  return text;
}

interface IssueProps {
  api: Api;
  // The class path, such as /workspaces/{id}/classes/{id}.
  path: string;
  onIssued: () => void;
}

export function IssueSection({ api, path, onIssued }: IssueProps) {
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const [statusUrl, setStatusUrl] = useState("");
  const progress = useProgress(api, statusUrl);

  async function issue(): Promise<void> {
    setSending(true);
    setProblem("");
    // A retry answers with the same job, so clear it to start polling again.
    setStatusUrl("");
    const { data } = await api(`${path}/issue`, {
      consent,
      consentVersion: CONSENT_VERSION,
    });
    setSending(false);
    if (!hasStrings(data, "jobId")) return setProblem(SOMETHING_WRONG);
    const workspace = path.slice(0, path.indexOf("/classes/"));
    setStatusUrl(`${workspace}/issue-jobs/${encodeURIComponent(data.jobId)}`);
    // Issuing gives each student a new ID, so the list is read again.
    onIssued();
  }

  return (
    <section aria-labelledby="issue">
      <h3 id="issue">Certificates</h3>
      <label>
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        Parents agreed to a public verify page with given name and initial
      </label>
      <button
        type="button"
        disabled={!consent || sending}
        onClick={() => void issue()}
      >
        Issue certificates
      </button>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p role="status">{progress}</p>
    </section>
  );
}
