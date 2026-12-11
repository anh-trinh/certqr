interface MastheadProps {
  email: string | undefined;
  onSignOut: () => void;
}

export function Masthead({ email, onSignOut }: MastheadProps) {
  return (
    <header className="masthead">
      <span className="brand">CertQR</span>
      <span className="account">{email}</span>
      <button type="button" className="quiet" onClick={onSignOut}>
        Sign out
      </button>
    </header>
  );
}
