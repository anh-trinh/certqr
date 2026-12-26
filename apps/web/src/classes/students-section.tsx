import { useRef } from "react";
import { useLoad, type Api } from "../api.ts";
import { LoadProblem } from "../forms.tsx";
import { readStudents } from "./loaders.ts";
import { PasteStudents } from "./paste-students.tsx";

const link = (url: string) => url.replace("https://scratch.mit.edu/", "");

// Rendered only for people who may see names: the API refuses everyone else.
export function StudentsSection({ api, path }: { api: Api; path: string }) {
  const [students, retry] = useLoad(api, path, readStudents);
  // The paste box stays on screen while the list reloads after a save, so its
  // "Saved" message and the keyboard focus are not lost with it.
  const count = useRef<number | null>(null);
  if (students.state === "ready") count.current = students.data.length;

  return (
    <>
      {students.state === "loading" && count.current === null && (
        <p role="status">Loading the students…</p>
      )}
      {students.state === "failed" && <LoadProblem onRetry={retry} />}
      {students.state === "missing" && (
        <p className="problem" role="alert">
          This class is not available.
        </p>
      )}
      {students.state === "ready" &&
        (students.data.length === 0 ? (
          <p>No students yet. Paste your list below.</p>
        ) : (
          <table className="register">
            <caption>Students ({students.data.length})</caption>
            <thead>
              <tr>
                <th scope="col">First name</th>
                <th scope="col">Family name</th>
                <th scope="col">Scratch project</th>
                <th scope="col">Project title</th>
              </tr>
            </thead>
            <tbody>
              {students.data.map((student) => (
                <tr key={student.id}>
                  <td>{student.givenName}</td>
                  <td>{student.familyName}</td>
                  <td>{link(student.scratchUrl)}</td>
                  <td>{student.projectTitle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      {count.current !== null && (
        <PasteStudents
          api={api}
          path={path}
          saved={count.current}
          onSaved={(added) => {
            // The count stays right if the reload below fails.
            count.current = (count.current ?? 0) + added;
            retry();
          }}
        />
      )}
    </>
  );
}
