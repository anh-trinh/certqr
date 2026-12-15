import type { Logger } from "@aws-lambda-powertools/logger";
import { Created, type ApiEvent, type Route } from "../http/http-handler.ts";
import { jsonBody } from "../http/json-body.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { callerSub, workspaceGuard } from "../workspaces/access.ts";
import type { MembershipReader } from "../workspaces/domain/repository.ts";
import { check } from "./domain/check.ts";
import {
  parsePreviewRequest,
  PREVIEW_LINK_SECONDS,
  previewValues,
  type LibraryReader,
  type PreviewLinks,
  type PreviewRenderer,
} from "./domain/preview.ts";
import type { TemplateRepository } from "./domain/repository.ts";
import { sanitise } from "./domain/sanitise.ts";
import {
  fieldsOf,
  parseHtml,
  parseNewTemplate,
  type TemplateVersion,
} from "./domain/template.ts";
import { LIBRARY } from "./library/library.ts";

const TEMPLATE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION = /^[1-9][0-9]{0,5}$/;

export interface TemplateDependencies {
  templates: TemplateRepository;
  renderer: PreviewRenderer;
  links: PreviewLinks;
  library: LibraryReader;
  memberships: MembershipReader;
  logger: Logger;
  newId: () => string;
  now: () => Date;
}

// The caller chooses these, so they are checked before they reach a key.
function pathValue(event: ApiEvent, name: string, shape: RegExp): string {
  const value = event.pathParameters?.[name] ?? "";
  if (!shape.test(value)) throw new DomainError("not-found");
  return value;
}

// One entry for each template; its latest version gives the name.
function byTemplate(rows: TemplateVersion[]) {
  const sorted = [...rows].sort((a, b) => a.version - b.version);
  return [...new Set(sorted.map((row) => row.templateId))].map((id) => {
    const own = sorted.filter((row) => row.templateId === id);
    return {
      id,
      name: own.at(-1)!.name,
      versions: own.map(({ version, hash, createdAt }) => ({
        version,
        hash,
        createdAt,
      })),
    };
  });
}

export function templateRoutes({
  templates,
  renderer,
  links,
  library,
  memberships,
  logger,
  newId,
  now,
}: TemplateDependencies): Record<string, Route> {
  const guard = workspaceGuard(memberships, logger);

  async function store(
    event: ApiEvent,
    workspaceId: string,
    templateId: string,
    version: number,
  ) {
    const { name, html } = parseNewTemplate(jsonBody(event));
    const createdAt = now().toISOString();
    const saved = await templates.save(
      { workspaceId, templateId, name, createdAt },
      sanitise(html).html,
      version,
    );
    return new Created({ id: templateId, version: saved.version });
  }

  // No workspace, so no role to check: the same list for every signed-in user.
  const listLibrary: Route = (event) => {
    callerSub(event);
    return Promise.resolve({ items: LIBRARY });
  };

  // Only the ids in LIBRARY reach the bucket key.
  const readLibrary: Route = async (event) => {
    callerSub(event);
    const entry = LIBRARY.find(
      ({ id }) => id === event.pathParameters?.["libraryId"],
    );
    if (!entry) throw new DomainError("not-found");
    const html = await library.read(entry.id);
    return { ...entry, html, fields: fieldsOf(html) };
  };

  const create: Route = async (event) => {
    const { workspaceId } = await guard(event, "templates:create");
    return store(event, workspaceId, newId(), 1);
  };

  const addVersion: Route = async (event) => {
    const { workspaceId } = await guard(event, "templates:create");
    const templateId = pathValue(event, "templateId", TEMPLATE_ID);
    const existing = await templates.list(workspaceId, templateId);
    if (existing.length === 0) throw new DomainError("not-found");
    const latest = Math.max(...existing.map((row) => row.version));
    return store(event, workspaceId, templateId, latest + 1);
  };

  const list: Route = async (event) => {
    const { workspaceId } = await guard(event, "templates:list");
    return { items: byTemplate(await templates.list(workspaceId)) };
  };

  const read: Route = async (event) => {
    const { workspaceId } = await guard(event, "templates:list");
    const templateId = pathValue(event, "templateId", TEMPLATE_ID);
    const version = Number(pathValue(event, "version", VERSION));
    const found = await templates.find(workspaceId, templateId, version);
    if (!found) throw new DomainError("not-found");
    const { name, createdAt, hash, html } = found;
    return {
      id: templateId,
      version,
      name,
      createdAt,
      hash,
      html,
      fields: fieldsOf(html),
    };
  };

  // Saves nothing, but only an author has a use for it.
  const checkHtml: Route = async (event) => {
    await guard(event, "templates:create");
    const clean = sanitise(parseHtml(jsonBody(event)));
    return { html: clean.html, findings: check(clean) };
  };

  // Renders the stored object, not HTML from the request. The version is looked
  // up under the caller's workspace, so another tenant's key is never reached.
  const preview: Route = async (event) => {
    const { workspaceId } = await guard(event, "templates:create");
    const templateId = pathValue(event, "templateId", TEMPLATE_ID);
    const version = Number(pathValue(event, "version", VERSION));
    const { longName } = parsePreviewRequest(jsonBody(event));
    const found = await templates.find(workspaceId, templateId, version);
    if (!found) throw new DomainError("not-found");
    const file = await renderer.render(found.s3Key, previewValues(longName));
    return {
      url: await links.link(file),
      expiresInSeconds: PREVIEW_LINK_SECONDS,
    };
  };

  const root = "/api/workspaces/{workspaceId}/templates";
  return {
    "GET /api/library": listLibrary,
    "GET /api/library/{libraryId}": readLibrary,
    [`POST ${root}`]: create,
    [`POST ${root}/{templateId}/versions`]: addVersion,
    [`GET ${root}`]: list,
    [`GET ${root}/{templateId}/versions/{version}`]: read,
    [`POST ${root}/check`]: checkHtml,
    [`POST ${root}/{templateId}/versions/{version}/preview`]: preview,
  };
}
