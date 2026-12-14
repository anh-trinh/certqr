import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Masthead } from "./masthead.tsx";

export interface SessionProps {
  email: string | undefined;
  signOutFailed: boolean;
  onSignOut: () => void;
}

interface PageProps {
  title: string;
  session: SessionProps;
  children: ReactNode;
}

export function Page({ title, session, children }: PageProps) {
  const heading = useRef<HTMLHeadingElement>(null);

  // A screen reader hears the new page after in-app navigation. Layout effect:
  // the heading has focus in the commit that shows it, not later.
  useLayoutEffect(() => {
    document.title = `${title} - CertQR`;
    heading.current?.focus();
  }, [title]);

  return (
    <>
      <Masthead email={session.email} onSignOut={session.onSignOut} />
      <main className="page">
        {session.signOutFailed && (
          <p className="problem" role="alert">
            Sign-out did not finish. You are still signed in. Try again.
          </p>
        )}
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {children}
      </main>
    </>
  );
}
