export type DomainErrorKind =
  | "invalid"
  | "unauthenticated"
  | "forbidden"
  | "not-found"
  | "conflict"
  | "too-large";

// The message is for tests and debugging. The HTTP adapter never sends it.
export class DomainError extends Error {
  readonly kind: DomainErrorKind;

  constructor(kind: DomainErrorKind, message: string = kind) {
    super(message);
    this.name = "DomainError";
    this.kind = kind;
  }
}
