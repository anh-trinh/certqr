import type { ApiEvent } from "../http/http-handler.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { CERTIFICATE_ID } from "./domain/certificate-id.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The caller chooses these, so they are checked before they reach a key.
// A student is known by a UUID until issuing gives it a certificate ID.
export function pathId(event: ApiEvent, name: string): string {
  const value = event.pathParameters?.[name] ?? "";
  const known =
    UUID.test(value) || (name === "studentId" && CERTIFICATE_ID.test(value));
  if (!known) throw new DomainError("not-found");
  return value;
}
