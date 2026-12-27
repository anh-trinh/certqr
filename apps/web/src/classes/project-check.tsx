import { useState } from "react";
import { projectIdOf } from "../../../../services/api/src/classes/domain/parse.ts";
import type { Api } from "../api.ts";
import { SOMETHING_WRONG } from "../forms.tsx";
import type { ListedStudent } from "./loaders.ts";

const CHANGED =
  "Not saved: the link or title has changed. Check the project again.";

// The only place the app loads anything from Scratch: a player a person opened
// (ADR 0021).
export function ProjectCheck({
  api,
  path,
  student,
  onChanged,
}: {
  api: Api;
  path: string;
  student: ListedStudent;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const name = `${student.givenName} ${student.familyName}`.trim();
  const projectId = projectIdOf(student.scratchUrl);

  async function save(confirmed: boolean): Promise<void> {
    setSaving(true);
    setProblem("");
    const url = `${path}/${encodeURIComponent(student.id)}/confirmation`;
    const { scratchUrl, projectTitle } = student;
    const { status } = confirmed
      ? await api(url, { scratchUrl, projectTitle }, "PUT")
      : await api(url, undefined, "DELETE");
    if (status !== 204) {
      setProblem(status === 409 ? CHANGED : SOMETHING_WRONG);
    }
    setSaving(false);
    onChanged();
  }

  return (
    <section aria-labelledby="project-check">
      <h3 id="project-check">{name}</h3>
      <p>{student.projectTitle}</p>
      <iframe
        key={student.id}
        title={`Scratch project of ${name}`}
        src={`https://scratch.mit.edu/projects/${projectId ?? ""}/embed`}
        width={485}
        height={402}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
      />
      <label>
        <input
          type="checkbox"
          checked={Boolean(student.confirmation)}
          disabled={saving}
          onChange={(event) => void save(event.target.checked)}
        />
        This project is shared and belongs to this student
      </label>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
