import { expect, type Answer, type Call } from "./fixtures.ts";

const RESET =
  'Reset the synthetic users: see "Reset the synthetic users" in docs/runbooks/auth.md.';

const SHARED = "Acceptance";
const MAX_OWNED = 5;

export interface Finding {
  code: string;
  fix: string;
  detail?: string;
}

export interface LibraryTemplate {
  id: string;
  name: string;
  html: string;
}

interface Listed {
  id: string;
  name: string;
  role: string;
}

export interface Saved {
  id: string;
  version: number;
}

export interface Version extends Saved {
  name: string;
  hash: string;
  html: string;
}

// The gateway and the functions word an error their own way. Neither may say
// what is behind them.
export function expectRefused(answer: Answer, status: number): void {
  expect(answer.status).toBe(status);
  expect(answer.text.length).toBeLessThan(300);
  expect(answer.text).not.toMatch(
    /arn:|amazonaws|dynamo|certqr-|node_modules|\/var\/task|\.[cm]?[jt]s\b|\bat \S+ \(/i,
  );
}

// The words of a refusal, without the id that differs every time.
export function wordsOf({ status, body }: Answer): unknown {
  const { error } = body as { error: Record<string, unknown> };
  return { status, code: error["code"], message: error["message"] };
}

async function owned(call: Call): Promise<Listed[]> {
  const list = await call<{ items: Listed[] }>("GET", "/workspaces");
  expect(list.status).toBe(200);
  return list.body.items.filter(({ role }) => role === "owner");
}

export async function requireRoom(call: Call): Promise<void> {
  if ((await owned(call)).length < MAX_OWNED) return;
  throw new Error(`The user owns ${String(MAX_OWNED)} workspaces. ${RESET}`);
}

export async function createWorkspace(
  call: Call,
  name: string,
): Promise<string> {
  await requireRoom(call);
  const made = await call<{ id: string }>("POST", "/workspaces", { name });
  expect(made.status).toBe(201);
  return made.body.id;
}

export async function invite(
  owner: Call,
  workspaceId: string,
  email: string,
  role = "issuer",
): Promise<{ id: string; link: string; token: string }> {
  const made = await owner<{ id: string; link: string }>(
    "POST",
    `/workspaces/${workspaceId}/invites`,
    { email, role },
  );
  expect(made.status).toBe(201);
  const { id, link } = made.body;
  return { id, link, token: new URL(link).hash.replace("#token=", "") };
}

// Workspaces cannot be deleted and a user owns five at most, so the specs that
// do not need a new one share this one, with issuer-b in it as an issuer.
export async function sharedWorkspace(
  owner: Call,
  issuer: Call,
): Promise<string> {
  const known = (await owned(owner)).find(({ name }) => name === SHARED);
  const id = known?.id ?? (await createWorkspace(owner, SHARED));
  if ((await issuer("GET", `/workspaces/${id}`)).status === 200) return id;

  const { email } = (await issuer<{ email: string }>("GET", "/me")).body;
  const { token } = await invite(owner, id, email);
  expect((await issuer("POST", "/invites/accept", { token })).status).toBe(204);
  return id;
}

export async function saveTemplate(
  call: Call,
  workspaceId: string,
  template: { name: string; html: string },
): Promise<Saved> {
  const made = await call<Saved>(
    "POST",
    `/workspaces/${workspaceId}/templates`,
    template,
  );
  expect(made.status).toBe(201);
  return made.body;
}

// A class of fake students, every project confirmed, ready to issue.
export async function confirmedClass(
  owner: Call,
  workspaceId: string,
  pupils: readonly { givenName: string; familyName: string }[],
  html = "<p data-fit>{{student_name}}</p>",
) {
  const template = await saveTemplate(owner, workspaceId, {
    name: "Issue template",
    html,
  });
  const classes = `/workspaces/${workspaceId}/classes`;
  const made = await owner<{ id: string }>("POST", classes, {
    name: "Issue",
    teacherName: "Terry Teacher",
    issueDate: "2026-12-01",
    templateId: template.id,
    templateVersion: template.version,
  });
  expect(made.status).toBe(201);
  const students = `${classes}/${made.body.id}/students`;
  const rows = pupils.map((pupil, index) => ({
    ...pupil,
    scratchUrl: `https://scratch.mit.edu/projects/90020${String(index)}`,
    projectTitle: "Maze",
  }));
  expect((await owner("POST", students, { rows })).status).toBe(201);
  const listed = await owner<{
    items: { id: string; scratchUrl: string; projectTitle: string }[];
  }>("GET", students);
  for (const { id, scratchUrl, projectTitle } of listed.body.items) {
    const saved = await owner("PUT", `${students}/${id}/confirmation`, {
      scratchUrl,
      projectTitle,
    });
    expect(saved.status).toBe(204);
  }
  return { id: made.body.id, issue: `${classes}/${made.body.id}/issue` };
}
