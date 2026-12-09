import { httpHandler } from "./http/http-handler.ts";
import { getMe } from "./identity/me.ts";

// One function serves the API; add a route table here when a second route arrives.
export const handler = httpHandler(getMe);
