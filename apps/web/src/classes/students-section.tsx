import { useRef, useState } from "react";
import {
  canIssue,
  unconfirmed,
} from "../../../../services/api/src/classes/domain/issue.ts";
import { projectIdOf } from "../../../../services/api/src/classes/domain/parse.ts";
import { useLoad, type Api } from "../api.ts";
import { LoadProblem } from "../forms.tsx";
import { IssueSection } from "./issue-section.tsx";
import { readStudents, type ListedStudent } from "./loaders.ts";
import { PasteStudents } from "./paste-students.tsx";
import { ProjectCheck } from "./project-check.tsx";

const link = (url: string) => url.replace("https://scratch.mit.edu/", "");
const fullName = (student: ListedStudent) =>
  `${student.givenName} ${student.familyName}`.trim();

function Readiness({ students }: { students: ListedStudent[] }) {
  const confirmed = students.filter((student) => student.confirmation);
  return (
    <>
      <p role="status">
        {confirmed.length} of {students.length} rows confirmed.
      </p>
      {!canIssue(students) && (
        <p>
          Certificates cannot be issued yet. Check the project of:{" "}
          {unconfirmed(students).map(fullName).join(", ")}.
        </p>
      )}
    </>
  );
}

function Register({
  students,
  onCheck,
}: {
  students: ListedStudent[];
  onCheck: (id: string) => void;
}) {
  return (
    <table className="register">
      <caption>Students ({students.length})</caption>
      <thead>
        <tr>
          <th scope="col">First name</th>
          <th scope="col">Family name</th>
          <th scope="col">Scratch project</th>
          <th scope="col">Project title</th>
          <th scope="col">Check</th>
        </tr>
      </thead>
      <tbody>
        {students.map((student) => (
          <tr key={student.id}>
            <td>{student.givenName}</td>
            <td>{student.familyName}</td>
            <td>{link(student.scratchUrl)}</td>
            <td>{student.projectTitle}</td>
            <td>
              {student.confirmation ? "Confirmed " : ""}
              {projectIdOf(student.scratchUrl) && (
                <button
                  type="button"
                  aria-label={`Check project of ${fullName(student)}`}
                  onClick={() => onCheck(student.id)}
                >
                  Check project
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Notices({
  state,
  first,
  onRetry,
}: {
  state: "loading" | "failed" | "missing" | "ready";
  first: boolean;
  onRetry: () => void;
}) {
  if (state === "failed") return <LoadProblem onRetry={onRetry} />;
  if (state === "missing") {
    return (
      <p className="problem" role="alert">
        This class is not available.
      </p>
    );
  }
  return state === "loading" && first ? (
    <p role="status">Loading the students…</p>
  ) : null;
}

// Stays mounted while the list reloads, so the job progress is not lost.
function IssueSlot({
  api,
  path,
  students,
  onIssued,
}: {
  api: Api;
  path: string;
  students: ListedStudent[] | null;
  onIssued: () => void;
}) {
  const jobId = students?.find((student) => student.jobId)?.jobId;
  const canStart = !students || canIssue(students);
  if (!canStart && !jobId) return null;
  const classPath = path.replace(/\/students$/, "");
  return (
    <IssueSection
      api={api}
      path={classPath}
      onIssued={onIssued}
      jobId={jobId}
      canStart={canStart}
    />
  );
}

// Rendered only for people who may see names: the API refuses everyone else.
export function StudentsSection({ api, path }: { api: Api; path: string }) {
  const [students, retry, reload] = useLoad(api, path, readStudents);
  const [openId, setOpenId] = useState("");
  // The paste box stays on screen while the list reloads after a save, so its
  // "Saved" message and the keyboard focus are not lost with it.
  const count = useRef<number | null>(null);
  if (students.state === "ready") count.current = students.data.length;
  const open =
    students.state === "ready"
      ? students.data.find((student) => student.id === openId)
      : undefined;

  return (
    <>
      <Notices
        state={students.state}
        first={count.current === null}
        onRetry={retry}
      />
      {students.state === "ready" &&
        (students.data.length === 0 ? (
          <p>No students yet. Paste your list below.</p>
        ) : (
          <>
            <Register students={students.data} onCheck={setOpenId} />
            <Readiness students={students.data} />
          </>
        ))}
      {count.current !== null && count.current > 0 && (
        <IssueSlot
          api={api}
          path={path}
          students={students.state === "ready" ? students.data : null}
          onIssued={reload}
        />
      )}
      {open && (
        <ProjectCheck
          key={open.id}
          api={api}
          path={path}
          student={open}
          onChanged={reload}
        />
      )}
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
