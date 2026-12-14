import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { hasStrings, type Api } from "../api.ts";
import { SOMETHING_WRONG, TextField } from "../forms.tsx";

// Printable ASCII with one @, at most 254, as the API requires.
function isEmail(value: string): boolean {
  return value.length <= 254 && /^[!-?A-~]+@[!-?A-~]+$/.test(value);
}

// The link exists only in this component's state: the API never shows it again.
function InviteLink({ link }: { link: string }) {
  const [copied, setCopied] = useState("");
  const field = useRef<HTMLInputElement>(null);

  // Layout effect: focus moves in the commit that shows the field, not later.
  useLayoutEffect(() => field.current?.focus(), []);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Link copied.");
    } catch (error) {
      console.error("Copying the invite link failed", error);
      setCopied("Could not copy. Select the link and copy it yourself.");
    }
  }

  return (
    <div className="handover">
      <TextField
        ref={field}
        label="Invite link"
        hint="Copy it now and send it yourself. It is shown only once."
        readOnly
        value={link}
        onFocus={(event) => event.target.select()}
      />
      <button type="button" onClick={() => void copy()}>
        Copy link
      </button>
      <p role="status">{copied}</p>
    </div>
  );
}

export function InviteForm({ api, path }: { api: Api; path: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [error, setError] = useState("");
  const [problem, setProblem] = useState("");
  const [link, setLink] = useState("");
  const sending = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  function refuseEmail(): void {
    setError("Enter an email address, such as name@example.org.");
    input.current?.focus();
  }

  async function create(address: string): Promise<void> {
    const { status, data } = await api(path, { email: address, role });
    if (status === 201 && hasStrings(data, "link")) {
      setLink(data.link);
      setEmail("");
    } else if (status === 400) {
      refuseEmail();
    } else {
      setProblem(
        status === 409
          ? "Not created. There are too many invites waiting."
          : SOMETHING_WRONG,
      );
    }
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (sending.current) return;
    const address = email.trim();
    setError("");
    setProblem("");
    if (!isEmail(address)) return refuseEmail();
    sending.current = true;
    await create(address);
    sending.current = false;
  }

  return (
    <>
      <form noValidate onSubmit={(event) => void submit(event)}>
        <h2>Invite a person</h2>
        <TextField
          ref={input}
          label="Email address"
          type="email"
          autoComplete="off"
          value={email}
          error={error}
          onChange={(event) => setEmail(event.target.value)}
        />
        <div className="field">
          <label htmlFor="invite-role">Role</label>
          <select
            id="invite-role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="viewer">viewer</option>
            <option value="issuer">issuer</option>
            <option value="editor">editor</option>
          </select>
        </div>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <button type="submit">Create invite link</button>
      </form>
      {/* A new link remounts, which clears the old "copied" message. */}
      {link && <InviteLink key={link} link={link} />}
    </>
  );
}
