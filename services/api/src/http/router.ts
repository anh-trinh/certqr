import { DomainError } from "../shared/domain/errors.ts";
import type { Route } from "./http-handler.ts";

// Keyed by the gateway's route key, such as "GET /api/me".
export function router(routes: Record<string, Route>): Route {
  return async (event) => {
    const route = routes[event.routeKey];
    if (!route) throw new DomainError("not-found");
    return route(event);
  };
}
