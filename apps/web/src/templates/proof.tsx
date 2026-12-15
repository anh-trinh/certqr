import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

// A4 landscape at 96 dpi, as the renderer draws it.
export const PAGE_WIDTH = 1123;
export const PAGE_HEIGHT = 794;

// How much to shrink the page to fit the sheet it sits on.
function useFit() {
  const sheet = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.6);

  useLayoutEffect(() => {
    const element = sheet.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth > 0) setFit(element.clientWidth / PAGE_WIDTH);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  return { sheet, fit };
}

// A sheet of paper at the shape of a certificate, with what it shows said
// underneath: a proof is only worth trusting if it says what it is.
export function Proof({
  caption,
  children,
}: {
  caption: string;
  children: ReactNode;
}) {
  return (
    <figure className="proof">
      {children}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

// The template, filled, in a frame that may run nothing. An empty `sandbox`
// gives it no scripts, no forms, no popups and no origin of its own (T05).
export function QuickProof({ title, html }: { title: string; html: string }) {
  const { sheet, fit } = useFit();
  return (
    <Proof caption="Quick preview. Fonts and fitting may differ from the exact preview.">
      <div className="sheet" ref={sheet}>
        <iframe
          title={title}
          sandbox=""
          tabIndex={-1}
          srcDoc={html}
          width={PAGE_WIDTH}
          height={PAGE_HEIGHT}
          style={{ transform: `scale(${String(fit)})` }}
        />
      </div>
    </Proof>
  );
}
