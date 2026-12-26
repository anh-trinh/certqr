import { useId, useMemo, useRef, useState } from "react";
import { SOMETHING_WRONG } from "../forms.tsx";
import type { Api } from "../api.ts";
// One parser for the browser and the API, so the preview never disagrees with
// what the server accepts. It is plain code with no imports.
import {
  MAX_NAME_LENGTH,
  MAX_ROWS,
  parsePaste,
  type PasteError,
  type StudentRow,
} from "../../../../services/api/src/classes/domain/parse.ts";

// Room for a full class at the longest names and links, with some slack.
const MAX_PASTE_LENGTH = 20_000;

const PROBLEMS: Record<PasteError["code"], string> = {
  "missing-name": "the first name is missing.",
  "bad-characters": "a name has a hidden or control character. Retype it.",
  "name-too-long": `a name is longer than ${String(MAX_NAME_LENGTH)} characters.`,
  "bad-link":
    "the Scratch link must look like https://scratch.mit.edu/projects/123456.",
  "duplicate-project": "this project is already on an earlier line.",
  "too-many-rows": `a class can have at most ${String(MAX_ROWS)} students.`,
};

function LineErrors({ errors }: { errors: PasteError[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="problem">
      {errors.map(({ line, code }) => (
        <li key={`${String(line)}:${code}`}>
          Line {line}: {PROBLEMS[code]}
        </li>
      ))}
    </ul>
  );
}

function Preview({ rows }: { rows: StudentRow[] }) {
  if (rows.length === 0) return null;
  return (
    <table className="register">
      <caption>
        Preview: {rows.length} {rows.length === 1 ? "student" : "students"}{" "}
        ready
      </caption>
      <thead>
        <tr>
          <th scope="col">First name</th>
          <th scope="col">Family name</th>
          <th scope="col">Scratch project</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.scratchUrl}>
            <td>{row.givenName}</td>
            <td>{row.familyName}</td>
            <td>{row.scratchUrl.replace("https://scratch.mit.edu/", "")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function refusal(status: number): string {
  if (status === 409) {
    return "Not saved. A Scratch project may already be in this class.";
  }
  return status === 400
    ? "Not saved. Check every line, and that this class has room."
    : SOMETHING_WRONG;
}

interface PasteStudentsProps {
  api: Api;
  path: string;
  saved: number;
  onSaved: (added: number) => void;
}

export function PasteStudents({
  api,
  path,
  saved,
  onSaved,
}: PasteStudentsProps) {
  const id = useId();
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const { rows, errors } = useMemo(() => parsePaste(text), [text]);
  const room = MAX_ROWS - saved;
  const tooMany = rows.length > room;

  function change(value: string): void {
    setText(value);
    setTried(false);
    setMessage("");
    setFailed(false);
  }

  async function save(): Promise<void> {
    if (sending.current) return;
    setTried(true);
    if (rows.length === 0 || errors.length > 0 || tooMany) {
      box.current?.focus();
      return;
    }
    sending.current = true;
    const { status } = await api(path, { rows });
    sending.current = false;
    if (status === 201) {
      setText("");
      setTried(false);
      setMessage(
        `Saved ${String(rows.length)} ${rows.length === 1 ? "student" : "students"}.`,
      );
      onSaved(rows.length);
    } else {
      setFailed(true);
      setMessage(refusal(status));
    }
  }

  const empty = tried && text.trim() === "";
  const invalid = errors.length > 0 || tooMany || empty;
  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Add students</h2>
      <div className="field">
        <label htmlFor={`${id}-box`}>Students from your spreadsheet</label>
        <textarea
          ref={box}
          id={`${id}-box`}
          rows={8}
          maxLength={MAX_PASTE_LENGTH}
          value={text}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-hint ${id}-problems`}
          onChange={(event) => change(event.target.value)}
        />
        <p id={`${id}-hint`} className="hint">
          One student per line: first name, family name and Scratch project
          link. Copy the three columns from your spreadsheet and paste them
          here. Up to {room} more students fit in this class.
        </p>
      </div>
      <div id={`${id}-problems`}>
        {empty && (
          <p className="problem" role="alert">
            Paste at least one student.
          </p>
        )}
        {tooMany && errors.length === 0 && (
          <p className="problem">
            This class has {saved} students, so {room} more fit. Remove{" "}
            {rows.length - room} lines.
          </p>
        )}
        <LineErrors errors={errors} />
      </div>
      <Preview rows={rows} />
      <button type="button" onClick={() => void save()}>
        Save students
      </button>
      <p
        role={failed ? "alert" : "status"}
        className={failed ? "problem" : undefined}
      >
        {message}
      </p>
    </section>
  );
}
