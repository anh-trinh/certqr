import { useId, useRef, useState } from "react";
import type { Api } from "../api.ts";
import { SOMETHING_WRONG } from "../forms.tsx";
import { CopyPrompt } from "./copy-prompt.tsx";
import { readChecked, type Checked } from "./loaders.ts";
import { buildFixPrompt } from "./prompt.ts";

// The API refuses more than this, so the box does not take more.
const MAX_PASTE_LENGTH = 300 * 1024;

// What each finding means to a person who does not write HTML.
const PLAIN: Record<string, string> = {
  "missing-a4": "The page is not set to A4.",
  "unknown-field": "A field is used that this app does not have.",
  "missing-student-name": "The student name is missing.",
  "name-without-data-fit": "The student name cannot shrink to fit a long name.",
  "missing-qr-code": "The QR code is missing.",
  "qr-too-small": "The QR code is too small to scan.",
  "removed-external-resource":
    "Something loaded from another site and was removed.",
  "removed-content": "Content that is not allowed was removed.",
  "unknown-font": "A font was used that is not one of ours.",
};

interface PasteCheckProps {
  api: Api;
  base: string;
}

// The editor pastes what the AI tool made. The checker runs again, and any
// findings become a prompt that asks the tool to fix them.
export function PasteCheck({ api, base }: PasteCheckProps) {
  const id = useId();
  const [html, setHtml] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [asked, setAsked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const sending = useRef(false);

  // A result is for the text that was checked, so new text drops it.
  function change(value: string): void {
    setHtml(value);
    setChecked(null);
    setAsked(false);
    setFailed(false);
  }

  async function check(): Promise<void> {
    if (sending.current || !html.trim()) return;
    sending.current = true;
    setChecking(true);
    setFailed(false);
    const { status, data } = await api(`${base}/templates/check`, { html });
    sending.current = false;
    setChecking(false);
    const read = status === 200 ? readChecked(data) : null;
    setChecked(read);
    setAsked(false);
    setFailed(read === null);
  }

  const findings = checked?.findings ?? [];
  return (
    <section aria-labelledby="paste-heading">
      <h2 id="paste-heading">Check what the AI tool made</h2>
      <div className="field">
        <label htmlFor={id}>HTML from your AI tool</label>
        <textarea
          id={id}
          rows={8}
          maxLength={MAX_PASTE_LENGTH}
          value={html}
          onChange={(event) => change(event.target.value)}
        />
      </div>
      <button type="button" aria-busy={checking} onClick={() => void check()}>
        Check HTML
      </button>
      {failed && (
        <p className="problem" role="alert">
          {SOMETHING_WRONG}
        </p>
      )}
      <p aria-live="polite">
        {checked &&
          (findings.length === 0
            ? "No problems found."
            : `${findings.length} ${findings.length === 1 ? "problem" : "problems"} found.`)}
      </p>
      {findings.length > 0 && checked && (
        <>
          <ul>
            {findings.map(({ code, detail }, index) => (
              <li key={`${index}:${code}:${detail ?? ""}`}>
                {PLAIN[code] ?? code}
                {detail ? ` (${detail})` : ""}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setAsked(true)}>
            Ask AI to fix
          </button>
          {asked && (
            <CopyPrompt
              label="Fix-it prompt for your AI tool"
              text={buildFixPrompt(checked.html, findings)}
            />
          )}
        </>
      )}
    </section>
  );
}
