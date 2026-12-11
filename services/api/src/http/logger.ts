import { Logger } from "@aws-lambda-powertools/logger";

// T13: nothing here may reach a log line, even if a caller passes it by mistake.
const REDACTED_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "token",
  "accesstoken",
  "access_token",
  "idtoken",
  "id_token",
  "refreshtoken",
  "refresh_token",
  "email",
  "givenname",
  "familyname",
  "body",
  "stack",
  // An invite link carries its token.
  "link",
]);

const REDACTED = "[redacted]";

export function createLogger(): Logger {
  return new Logger({
    serviceName: "certqr-api",
    jsonReplacerFn: (key, value) =>
      REDACTED_KEYS.has(key.toLowerCase()) ? REDACTED : value,
  });
}

export const logger = createLogger();
