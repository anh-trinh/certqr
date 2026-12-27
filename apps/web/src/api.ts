import { useEffect, useState } from "react";

// status 0 means the request never got an answer.
export interface Answer {
  status: number;
  data: unknown;
}

// A body makes the request a POST unless a method says otherwise.
export type Api = (
  path: string,
  body?: unknown,
  method?: "PUT" | "DELETE",
) => Promise<Answer>;

export function createApi(
  accessToken: string,
  onUnauthorized: () => void,
): Api {
  return async (path, body, method) => {
    const authorization = `Bearer ${accessToken}`;
    try {
      const response = await fetch(
        `/api${path}`,
        body === undefined
          ? { headers: { authorization }, ...(method && { method }) }
          : {
              method: method ?? "POST",
              headers: { authorization, "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      if (response.status === 401) onUnauthorized();
      if (!response.ok) console.error("API call failed", path, response.status);
      const data: unknown = await response.json().catch(() => null);
      return { status: response.status, data };
    } catch (error) {
      console.error("API call failed", path, error);
      return { status: 0, data: null };
    }
  };
}

export function hasStrings<K extends string>(
  value: unknown,
  ...keys: K[]
): value is Record<K, string> {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return keys.every((key) => typeof record[key] === "string");
}

export function listOf<K extends string>(
  data: unknown,
  ...keys: K[]
): Record<K, string>[] | null {
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) && items.every((it) => hasStrings(it, ...keys))
    ? items
    : null;
}

export type Loaded<T> =
  { state: "loading" | "missing" | "failed" } | { state: "ready"; data: T };

// `read` must be a module-level function: a new one each render would reload.
export function useLoad<T>(
  api: Api,
  path: string,
  read: (data: unknown) => T | null,
): [Loaded<T>, retry: () => void, reload: () => void] {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    void api(path).then(({ status, data }) => {
      if (stale) return;
      const value = status === 200 ? read(data) : null;
      if (value !== null) return setLoaded({ state: "ready", data: value });
      if (status === 404) return setLoaded({ state: "missing" });
      // A failed reload keeps what is shown, such as a link that appears once.
      setLoaded((now) => (now.state === "ready" ? now : { state: "failed" }));
    });
    return () => {
      stale = true;
    };
  }, [api, path, read, attempt]);

  // Reads again while what is shown stays on screen.
  function reload(): void {
    setAttempt((count) => count + 1);
  }

  function retry(): void {
    setLoaded({ state: "loading" });
    reload();
  }

  return [loaded, retry, reload];
}
