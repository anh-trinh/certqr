export class EmptyGivenNameError extends Error {
  constructor() {
    super("givenName must not be empty");
    this.name = "EmptyGivenNameError";
  }
}

export interface PersonName {
  readonly givenName: string;
  readonly familyName: string;
}

const clean = (value: string): string =>
  value.normalize("NFC").trim().replace(/\s+/g, " ");

/** Public form of a name: the given name plus the first letter of the family name. */
export function publicDisplayName({
  givenName,
  familyName,
}: PersonName): string {
  const given = clean(givenName);
  if (given === "") throw new EmptyGivenNameError();
  const initial = [...clean(familyName)][0];
  return initial === undefined ? given : `${given} ${initial}.`;
}
