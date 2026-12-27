import { useId, useState } from "react";

const COPIED = "Copied. Paste it into your AI tool.";
const NOT_COPIED =
  "Copying did not work. Select the text and copy it yourself.";

interface CopyPromptProps {
  label: string;
  text: string;
}

// A prompt is text for the person to carry to another tool. The note belongs
// to the text it was made for, so a changed prompt never shows "Copied".
export function CopyPrompt({ label, text }: CopyPromptProps) {
  const id = useId();
  const [done, setDone] = useState<{ text: string; ok: boolean } | null>(null);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setDone({ text, ok: true });
    } catch {
      setDone({ text, ok: false });
    }
  }

  const note = done?.text === text ? (done.ok ? COPIED : NOT_COPIED) : "";
  return (
    <div className="field prompt">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        readOnly
        rows={12}
        value={text}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" onClick={() => void copy()}>
        Copy prompt
      </button>
      <p
        aria-live="polite"
        className={done?.ok === false ? "problem" : undefined}
      >
        {note}
      </p>
    </div>
  );
}
