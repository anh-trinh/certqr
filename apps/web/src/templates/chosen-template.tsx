import { useLayoutEffect, useRef, useState } from "react";
import { useLoad, type Api } from "../api.ts";
import { LoadProblem, SOMETHING_WRONG } from "../forms.tsx";
import { ExactPreview } from "./exact-preview.tsx";
import { fill } from "./fill.ts";
import { parseChoice, readTemplate } from "./loaders.ts";
import { QuickProof } from "./proof.tsx";
import { sampleValues } from "./sample.ts";

interface SaveFirstProps {
  problem: string;
  saving: boolean;
  onSave: () => void;
}

// A library template has no saved version yet, and only a saved one is drawn.
function SaveFirst({ problem, saving, onSave }: SaveFirstProps) {
  return (
    <section aria-labelledby="save-heading">
      <h2 id="save-heading">Exact preview</h2>
      <p>
        The exact preview draws a saved version. Save this template to your
        workspace first.
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="button" aria-busy={saving} onClick={onSave}>
        Save to workspace
      </button>
    </section>
  );
}

// Where a saved version is: the template's id and its version number.
export interface SavedAs {
  id: string;
  version: string;
}

interface ReadyProps {
  api: Api;
  base: string;
  savedAs: SavedAs | undefined;
  onSaved: (made: SavedAs) => void;
  template: { name: string; html: string };
  longName: string;
  canAuthor: boolean;
}

function ReadyTemplate(props: ReadyProps) {
  const { api, base, savedAs, onSaved, template, longName, canAuthor } = props;
  const { name, html } = template;
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const exactButton = useRef<HTMLButtonElement>(null);
  const justSaved = useRef(false);

  // The Save button goes when the save works. Focus goes to what replaces it.
  useLayoutEffect(() => {
    if (!justSaved.current) return;
    justSaved.current = false;
    exactButton.current?.focus();
  }, [savedAs]);

  // A second press while the first is on its way would save a second copy.
  async function save(): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setProblem("");
    const { status, data } = await api(`${base}/templates`, { name, html });
    sending.current = false;
    setSaving(false);
    const made = data as { id?: unknown; version?: unknown } | null;
    if (
      status === 201 &&
      typeof made?.id === "string" &&
      typeof made.version === "number"
    ) {
      justSaved.current = true;
      onSaved({ id: made.id, version: String(made.version) });
    } else {
      setProblem(SOMETHING_WRONG);
    }
  }

  return (
    <>
      <section aria-labelledby="quick-heading">
        <h2 id="quick-heading">Quick preview</h2>
        <QuickProof
          title={`Quick preview of ${name}`}
          html={fill(html, sampleValues(longName))}
        />
      </section>
      {!canAuthor && (
        <p>
          Only owners and editors can save templates or draw exact previews.
        </p>
      )}
      {canAuthor && savedAs && (
        <ExactPreview
          key={longName}
          api={api}
          path={`${base}/templates/${encodeURIComponent(savedAs.id)}/versions/${savedAs.version}/preview`}
          longName={longName}
          templateName={name}
          buttonRef={exactButton}
        />
      )}
      {canAuthor && !savedAs && (
        <SaveFirst
          problem={problem}
          saving={saving}
          onSave={() => void save()}
        />
      )}
    </>
  );
}

interface ChosenProps {
  api: Api;
  base: string;
  choice: string;
  longName: string;
  canAuthor: boolean;
  // Library templates saved so far, by library id, kept above this component:
  // looking at another template and back must not save a second copy.
  savedLibrary: Record<string, SavedAs>;
  onSavedLibrary: (libraryId: string, made: SavedAs) => void;
}

// Keyed on the choice, so one template never shows another's state.
export function Chosen(props: ChosenProps) {
  const { api, base, choice, longName, canAuthor } = props;
  const { savedLibrary, onSavedLibrary } = props;
  const picked = parseChoice(choice);
  const path =
    picked.kind === "library"
      ? `/library/${encodeURIComponent(picked.id)}`
      : `${base}/templates/${encodeURIComponent(picked.id)}/versions/${picked.version}`;
  const [template, retry] = useLoad(api, path, readTemplate);

  if (template.state === "ready") {
    return (
      <ReadyTemplate
        api={api}
        base={base}
        savedAs={picked.kind === "saved" ? picked : savedLibrary[picked.id]}
        onSaved={(made) => onSavedLibrary(picked.id, made)}
        template={template.data}
        longName={longName}
        canAuthor={canAuthor}
      />
    );
  }
  if (template.state === "loading") {
    return <p role="status">Loading the template…</p>;
  }
  if (template.state === "missing") {
    return (
      <p className="problem" role="alert">
        This template is not available.
      </p>
    );
  }
  return <LoadProblem onRetry={retry} />;
}
