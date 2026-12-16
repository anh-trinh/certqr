import type { TemplateVersion } from "./template.ts";

export type TemplateDraft = Omit<TemplateVersion, "version" | "hash">;

// Append only: nothing here changes or removes a saved version.
export interface TemplateRepository {
  // Stores under the first free number from `version` up, or rejects with a
  // conflict. It never overwrites.
  save(
    draft: TemplateDraft,
    html: string,
    version: number,
  ): Promise<TemplateVersion>;
  list(workspaceId: string, templateId?: string): Promise<TemplateVersion[]>;
  find(
    workspaceId: string,
    templateId: string,
    version: number,
    // s3Key is for the renderer, which reads the stored object itself.
  ): Promise<(TemplateVersion & { html: string; s3Key: string }) | undefined>;
}
