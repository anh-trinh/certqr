import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { hasStrings, useLoad, type Api, type Loaded } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { LoadProblem, SOMETHING_WRONG, TextField } from "../forms.tsx";
import { readSaved, readWorkspace, type Saved } from "../templates/loaders.ts";
import { readClasses } from "./loaders.ts";

const CREATORS = ["owner", "issuer"];
const MAX_TEXT = 100;

interface Fields {
  name: string;
  teacherName: string;
  issueDate: string;
  template: string;
}

const NO_FIELDS: Fields = {
  name: "",
  teacherName: "",
  issueDate: "",
  template: "",
};

// The same limits as docs/api/openapi.yaml; the API stays the authority.
function problems(fields: Fields): Partial<Record<keyof Fields, string>> {
  const found: Partial<Record<keyof Fields, string>> = {};
  const text = (key: "name" | "teacherName", what: string) => {
    if (!fields[key].trim()) found[key] = `Enter ${what}.`;
    else if ([...fields[key].trim()].length > MAX_TEXT) {
      found[key] = `Use ${String(MAX_TEXT)} characters or fewer.`;
    }
  };
  text("name", "a course name");
  text("teacherName", "the teacher's name");
  if (!fields.issueDate)
    found.issueDate = "Choose the date for the certificates.";
  if (!fields.template) found.template = "Choose a template.";
  return found;
}

function CreateClassForm({
  api,
  base,
  templates,
}: {
  api: Api;
  base: string;
  templates: Saved[];
}) {
  const [fields, setFields] = useState<Fields>({
    ...NO_FIELDS,
    template: templates[0]?.id ?? "",
  });
  const [errors, setErrors] = useState<ReturnType<typeof problems>>({});
  const [problem, setProblem] = useState("");
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const navigate = useNavigate();
  const set = (key: keyof Fields) => (value: string) =>
    setFields((now) => ({ ...now, [key]: value }));

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (sending.current) return;
    const found = problems(fields);
    setErrors(found);
    setProblem("");
    if (Object.keys(found).length > 0) {
      form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      return;
    }
    const chosen = templates.find(({ id }) => id === fields.template);
    sending.current = true;
    const { status, data } = await api(`${base}/classes`, {
      name: fields.name.trim(),
      teacherName: fields.teacherName.trim(),
      issueDate: fields.issueDate,
      templateId: fields.template,
      templateVersion: chosen?.version,
    });
    sending.current = false;
    if (status === 201 && hasStrings(data, "id")) {
      void navigate(`${base}/classes/${encodeURIComponent(data.id)}`);
    } else {
      setProblem(SOMETHING_WRONG);
    }
  }

  return (
    <form ref={form} noValidate onSubmit={(event) => void submit(event)}>
      <h2>Create a class</h2>
      <TextField
        label="Course name"
        value={fields.name}
        error={errors.name ?? ""}
        onChange={(event) => set("name")(event.target.value)}
      />
      <TextField
        label="Teacher name"
        value={fields.teacherName}
        error={errors.teacherName ?? ""}
        onChange={(event) => set("teacherName")(event.target.value)}
      />
      <TextField
        label="Certificate date"
        type="date"
        value={fields.issueDate}
        error={errors.issueDate ?? ""}
        onChange={(event) => set("issueDate")(event.target.value)}
      />
      <div className="field">
        <label htmlFor="class-template">Template</label>
        <select
          id="class-template"
          value={fields.template}
          aria-invalid={errors.template ? true : undefined}
          aria-describedby={errors.template ? "class-template-note" : undefined}
          onChange={(event) => set("template")(event.target.value)}
        >
          {templates.map(({ id, name, version }) => (
            <option key={id} value={id}>
              {name} (version {version})
            </option>
          ))}
        </select>
        {errors.template && (
          <p id="class-template-note" className="problem">
            {errors.template}
          </p>
        )}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="submit">Create class</button>
    </form>
  );
}

function ClassList({
  state,
  base,
  retry,
}: {
  state: Loaded<
    { id: string; name: string; teacherName: string; issueDate: string }[]
  >;
  base: string;
  retry: () => void;
}) {
  if (state.state === "loading")
    return <p role="status">Loading the classes…</p>;
  if (state.state !== "ready") return <LoadProblem onRetry={retry} />;
  if (state.data.length === 0) return <p>No classes yet.</p>;
  return (
    <ul className="register">
      {state.data.map((entry) => (
        <li key={entry.id}>
          <Link to={`${base}/classes/${encodeURIComponent(entry.id)}`}>
            {entry.name}
          </Link>{" "}
          with {entry.teacherName}, {entry.issueDate}
        </li>
      ))}
    </ul>
  );
}

interface CreateProps {
  api: Api;
  base: string;
  templates: Loaded<Saved[]>;
  retry: () => void;
}

function CreateSection({ api, base, templates, retry }: CreateProps) {
  if (templates.state === "failed") return <LoadProblem onRetry={retry} />;
  if (templates.state !== "ready") return null;
  if (templates.data.length > 0) {
    return <CreateClassForm api={api} base={base} templates={templates.data} />;
  }
  return (
    <p>
      To create a class, first{" "}
      <Link to={`${base}/templates`}>save a template</Link>.
    </p>
  );
}

export function ClassesPage({
  api,
  session,
  workspaceId,
}: {
  api: Api;
  session: SessionProps;
  workspaceId: string;
}) {
  const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
  const [workspace, retryWorkspace] = useLoad(api, base, readWorkspace);
  const [classes, retryClasses] = useLoad(api, `${base}/classes`, readClasses);
  const [templates, retryTemplates] = useLoad(
    api,
    `${base}/templates`,
    readSaved,
  );
  const role = workspace.state === "ready" ? workspace.data.role : "";

  return (
    <Page title="Classes" session={session}>
      <p>
        <Link to={base}>Back to the workspace</Link>
      </p>
      {workspace.state === "missing" && (
        <p className="problem" role="alert">
          This workspace is not available.
        </p>
      )}
      {workspace.state === "failed" && <LoadProblem onRetry={retryWorkspace} />}
      <ClassList state={classes} base={base} retry={retryClasses} />
      {CREATORS.includes(role) && (
        <CreateSection
          api={api}
          base={base}
          templates={templates}
          retry={retryTemplates}
        />
      )}
    </Page>
  );
}
