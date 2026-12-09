export interface AppConfig {
  authority: string;
  clientId: string;
}

function isAppConfig(value: unknown): value is AppConfig {
  if (typeof value !== "object" || value === null) return false;
  const { authority, clientId } = value as Record<string, unknown>;
  return (
    typeof authority === "string" &&
    authority.startsWith("https://") &&
    typeof clientId === "string" &&
    clientId !== ""
  );
}

// The deploy writes this file, so one build serves every environment.
export async function loadConfig(
  fetchFile: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<AppConfig> {
  const response = await fetchFile("/config.json");
  const body: unknown = response.ok
    ? await response.json().catch(() => null)
    : null;
  if (!isAppConfig(body)) {
    throw new Error(`config.json is missing or invalid (${response.status})`);
  }
  return { authority: body.authority, clientId: body.clientId };
}
