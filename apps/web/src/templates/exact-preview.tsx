import { useState, type RefObject } from "react";
import { hasStrings, type Api } from "../api.ts";
import { SOMETHING_WRONG } from "../forms.tsx";
import { PAGE_HEIGHT, PAGE_WIDTH, Proof } from "./proof.tsx";

type Shown =
  { state: "idle" | "drawing" | "failed" } | { state: "ready"; url: string };

const LABELS = {
  idle: "Exact preview",
  drawing: "Exact preview",
  failed: "Try again",
  ready: "Draw again",
};
const ANNOUNCEMENTS = {
  idle: "",
  drawing: "Drawing the exact preview…",
  failed: "",
  ready: "Exact preview ready.",
};

interface ExactPreviewProps {
  api: Api;
  path: string;
  longName: string;
  templateName: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

// One button for the whole draw, so focus stays where it is, and one status
// line that is always there, so a screen reader hears each change. The picture
// is for one name: the parent keys this on the name, so a late reply for an old
// name lands on a component that is gone.
export function ExactPreview(props: ExactPreviewProps) {
  const { api, path, longName, templateName, buttonRef } = props;
  const [shown, setShown] = useState<Shown>({ state: "idle" });

  async function draw(): Promise<void> {
    if (shown.state === "drawing") return;
    setShown({ state: "drawing" });
    const { status, data } = await api(path, { longName });
    setShown(
      status === 200 && hasStrings(data, "url")
        ? { state: "ready", url: data.url }
        : { state: "failed" },
    );
  }

  return (
    <section aria-labelledby="exact-heading">
      <h2 id="exact-heading">Exact preview</h2>
      <p>
        Drawn by the same renderer that makes the certificates. The first one
        can take about six seconds.
      </p>
      <button
        ref={buttonRef}
        type="button"
        aria-busy={shown.state === "drawing"}
        onClick={() => void draw()}
      >
        {LABELS[shown.state]}
      </button>
      <p role="status">{ANNOUNCEMENTS[shown.state]}</p>
      {shown.state === "failed" && (
        <p className="problem" role="alert">
          {SOMETHING_WRONG}
        </p>
      )}
      {shown.state === "ready" && (
        <Proof caption="Exact preview, as it would print on A4 paper.">
          <div className="sheet">
            <img
              src={shown.url}
              width={PAGE_WIDTH * 2}
              height={PAGE_HEIGHT * 2}
              alt={`Exact preview of ${templateName} with the name ${longName}`}
              // A link lasts five minutes: a picture that cannot load asks to
              // be drawn again.
              onError={() => setShown({ state: "failed" })}
            />
          </div>
        </Proof>
      )}
    </section>
  );
}
