import { useEffect, useState } from "react";
import { CONSENT_VERSION } from "../../../../services/api/src/classes/domain/issue.ts";
import { hasStrings, type Api } from "../api.ts";
import { SOMETHING_WRONG } from "../forms.tsx";
import { DownloadPanel } from "./download-panel.tsx";

const POLL_MS = 3000;

interface Counts {
  total: number;
  pending: number;
  done: number;
  failed: number;
  pdf?: string;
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

const PDF_NOTES: Record<string, string> = {
  waiting: "Preparing the class PDF…",
  failed: "The class PDF could not be made. Issue again to retry.",
};

// Asks again only after the last answer, until nothing is pending and the class
// PDF is made or given up. A new round starts over.
function useProgress(api: Api, url: string, round: number) {
  const [counts, setCounts] = useState<Counts | null>(null);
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
      if (counts) setCounts(counts);
      if (counts?.pending !== 0 || counts.pdf === "waiting") {
        timer = setTimeout(() => void poll(), POLL_MS);
      }
    }
    void poll();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [api, url, round]);

  return { text, counts };
}

interface FormProps {
  api: Api;
  path: string;
  onStarted: (jobId: string) => void;
}

function IssueForm({ api, path, onStarted }: FormProps) {
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");

  async function issue(): Promise<void> {
    setSending(true);
    setProblem("");
    const { data } = await api(`${path}/issue`, {
      consent,
      consentVersion: CONSENT_VERSION,
    });
    setSending(false);
    if (!hasStrings(data, "jobId")) return setProblem(SOMETHING_WRONG);
    onStarted(data.jobId);
  }

  return (
    <>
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
    </>
  );
}

// The job's counts, and its files once there are some.
function JobProgress({
  api,
  url,
  round,
}: {
  api: Api;
  url: string;
  round: number;
}) {
  const { text, counts } = useProgress(api, url, round);
  return (
    <>
      <p role="status">{text}</p>
      {counts?.pdf && PDF_NOTES[counts.pdf] && (
        <p role="status">{PDF_NOTES[counts.pdf]}</p>
      )}
      {counts && counts.done > 0 && counts.pdf !== "waiting" && (
        <DownloadPanel
          api={api}
          url={`${url}/downloads`}
          version={`${String(counts.done)} ${counts.pdf ?? ""}`}
        />
      )}
    </>
  );
}

interface IssueProps {
  api: Api;
  // The class path, such as /workspaces/{id}/classes/{id}.
  path: string;
  onIssued: () => void;
  // The class's job, once it has been issued.
  jobId: string | undefined;
  // False while a row still needs a check.
  canStart: boolean;
}

export function IssueSection({
  api,
  path,
  onIssued,
  jobId,
  canStart,
}: IssueProps) {
  const [issuedJob, setIssuedJob] = useState("");
  const [round, setRound] = useState(0);
  const job = issuedJob || jobId;
  const workspace = path.slice(0, path.indexOf("/classes/"));
  const statusUrl = job
    ? `${workspace}/issue-jobs/${encodeURIComponent(job)}`
    : "";

  function started(id: string): void {
    setIssuedJob(id);
    // A retry answers with the same job, so poll it afresh.
    setRound((count) => count + 1);
    // Issuing gives each student a new ID, so the list is read again.
    onIssued();
  }

  return (
    <section aria-labelledby="issue">
      <h3 id="issue">Certificates</h3>
      {canStart && <IssueForm api={api} path={path} onStarted={started} />}
      <JobProgress api={api} url={statusUrl} round={round} />
    </section>
  );
}
