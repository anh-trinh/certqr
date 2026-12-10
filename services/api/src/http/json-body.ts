import { DomainError } from "../shared/domain/errors.ts";
import type { ApiEvent } from "./http-handler.ts";

export function jsonBody(event: ApiEvent): unknown {
  const body = event.body ?? "";
  const text = event.isBase64Encoded
    ? Buffer.from(body, "base64").toString("utf8")
    : body;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DomainError("invalid");
  }
}
