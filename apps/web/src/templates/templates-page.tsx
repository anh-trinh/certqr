import { useState } from "react";
import { Link } from "react-router";
import { useLoad, type Api } from "../api.ts";
import { Page, type SessionProps } from "../auth/page.tsx";
import { LoadProblem, TextField } from "../forms.tsx";
import { Chosen, type SavedAs } from "./chosen-template.tsx";
import { allReady, readLibrary, readSaved, readWorkspace } from "./loaders.ts";
import { PasteCheck } from "./paste-check.tsx";
import { PromptBuilder } from "./prompt-builder.tsx";
import { DEFAULT_LONG_NAME, MAX_LONG_NAME_LENGTH } from "./sample.ts";
import { TemplatePicker } from "./template-picker.tsx";

const AUTHORS = ["owner", "editor"];

interface TemplatesPageProps {
  api: Api;
  session: SessionProps;
  workspaceId: string;
}

export function TemplatesPage({
  api,
  session,
  workspaceId,
}: TemplatesPageProps) {
  const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
  const [workspace, retryWorkspace] = useLoad(api, base, readWorkspace);
  const [library, retryLibrary] = useLoad(api, "/library", readLibrary);
  const [saved, retrySaved] = useLoad(api, `${base}/templates`, readSaved);
  const [choice, setChoice] = useState("");
  const [savedLibrary, setSavedLibrary] = useState<Record<string, SavedAs>>({});
  const [name, setName] = useState(DEFAULT_LONG_NAME);

  const ready = allReady(workspace, library, saved);
  const states = [workspace, library, saved].map((load) => load.state);
  // Only what is not loaded is asked for again, so a typed name and a preview
  // on screen are not thrown away by one failed list.
  const retryAll = () => {
    const loads = [
      [workspace, retryWorkspace],
      [library, retryLibrary],
      [saved, retrySaved],
    ] as const;
    for (const [load, retry] of loads) if (load.state !== "ready") retry();
  };

  return (
    <Page title="Templates" session={session}>
      <p>
        <Link to={base}>Back to the workspace</Link>
      </p>
      {states.includes("loading") && !ready && (
        <p role="status">Loading the templates…</p>
      )}
      {workspace.state === "missing" && (
        <p className="problem" role="alert">
          This workspace is not available.
        </p>
      )}
      {workspace.state !== "missing" &&
        states.some((state) => state === "failed" || state === "missing") && (
          <LoadProblem onRetry={retryAll} />
        )}
      {ready && (
        <>
          <TemplatePicker
            library={ready.b}
            saved={ready.c}
            value={choice}
            onChange={setChoice}
          />
          <TextField
            label="Longest name in the class"
            hint="Both previews use it. Leave it empty to use the example."
            maxLength={MAX_LONG_NAME_LENGTH}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {choice && (
            <Chosen
              key={choice}
              api={api}
              base={base}
              choice={choice}
              longName={name.trim() || DEFAULT_LONG_NAME}
              canAuthor={AUTHORS.includes(ready.a.role)}
              savedLibrary={savedLibrary}
              onSavedLibrary={(libraryId, made) =>
                setSavedLibrary((now) => ({ ...now, [libraryId]: made }))
              }
            />
          )}
          {AUTHORS.includes(ready.a.role) && (
            <>
              <PromptBuilder />
              <PasteCheck api={api} base={base} />
            </>
          )}
        </>
      )}
    </Page>
  );
}
