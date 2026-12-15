export type DomainErrorKind = "invalid";

// The message is for tests and debugging.
export class DomainError extends Error {
  readonly kind: DomainErrorKind;

  constructor(kind: DomainErrorKind, message: string = kind) {
    super(message);
    this.name = "DomainError";
    this.kind = kind;
  }
}
