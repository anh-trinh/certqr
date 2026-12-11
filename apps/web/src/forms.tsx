import { useId, type ComponentProps } from "react";

export const SOMETHING_WRONG = "Something went wrong. Try again.";

interface TextFieldProps extends ComponentProps<"input"> {
  label: string;
  error?: string;
  hint?: string;
}

export function TextField({ label, error, hint, ...input }: TextFieldProps) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
      />
      {note && (
        <p id={`${id}-note`} className={error ? "problem" : "hint"}>
          {note}
        </p>
      )}
    </div>
  );
}

export function LoadProblem({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <p className="problem" role="alert">
        {SOMETHING_WRONG}
      </p>
      <button type="button" className="quiet" onClick={onRetry}>
        Try again
      </button>
    </>
  );
}
