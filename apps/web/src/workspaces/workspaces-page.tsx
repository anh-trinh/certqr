import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { hasStrings, listOf, useLoad, type Api } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { LoadProblem, SOMETHING_WRONG, TextField } from "../forms.tsx";

const readWorkspaces = (data: unknown) => listOf(data, "id", "name", "role");

// The same limits as docs/api/openapi.yaml; the API stays the authority.
function nameProblem(name: string): string {
  if (!name) return "Enter a name for the workspace.";
  // Characters, as the API counts them, not UTF-16 units.
  return [...name].length > 100 ? "Use 100 characters or fewer." : "";
}

function CreateWorkspaceForm({ api }: { api: Api }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [problem, setProblem] = useState("");
  const sending = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  function refuseName(message: string): void {
    setError(message);
    input.current?.focus();
  }

  async function create(name: string): Promise<void> {
    const { status, data } = await api("/workspaces", { name });
    if (status === 201 && hasStrings(data, "id")) {
      void navigate(`/workspaces/${encodeURIComponent(data.id)}`);
    } else if (status === 400) {
      refuseName("This name is not accepted. Use ordinary text.");
    } else {
      setProblem(
        status === 409
          ? "Not created. You may already own the most allowed (5)."
          : SOMETHING_WRONG,
      );
    }
  }

  // The button stays enabled while sending, so it keeps the keyboard focus.
  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const invalid = nameProblem(trimmed);
    setProblem("");
    setError("");
    if (invalid) return refuseName(invalid);
    sending.current = true;
    await create(trimmed);
    sending.current = false;
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <h2>Create a workspace</h2>
      <TextField
        ref={input}
        label="Workspace name"
        value={name}
        error={error}
        onChange={(event) => setName(event.target.value)}
      />
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="submit">Create workspace</button>
    </form>
  );
}

export function WorkspacesPage(props: { api: Api; session: SessionProps }) {
  const [list, retry] = useLoad(props.api, "/workspaces", readWorkspaces);

  return (
    <Page title="Your workspaces" session={props.session}>
      {list.state === "loading" && (
        <p role="status">Loading your workspaces…</p>
      )}
      {(list.state === "failed" || list.state === "missing") && (
        <LoadProblem onRetry={retry} />
      )}
      {list.state === "ready" && list.data.length === 0 && (
        <p>You do not have a workspace yet. Create one below.</p>
      )}
      {list.state === "ready" && list.data.length > 0 && (
        <ul className="register">
          {list.data.map((workspace) => (
            <li key={workspace.id}>
              <Link to={`/workspaces/${encodeURIComponent(workspace.id)}`}>
                {workspace.name}
              </Link>
              <span>{workspace.role}</span>
            </li>
          ))}
        </ul>
      )}
      <CreateWorkspaceForm api={props.api} />
    </Page>
  );
}
