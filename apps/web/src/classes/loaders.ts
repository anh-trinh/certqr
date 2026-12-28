import { hasStrings, listOf } from "../api.ts";

export const readClasses = (data: unknown) =>
  listOf(data, "id", "name", "teacherName", "issueDate");
export const readClass = (data: unknown) =>
  hasStrings(data, "name", "teacherName", "issueDate") ? data : null;
export interface ListedStudent {
  id: string;
  givenName: string;
  familyName: string;
  scratchUrl: string;
  projectTitle: string;
  confirmation?: { by: string; at: string };
  jobId?: string;
}

export const readStudents = (data: unknown): ListedStudent[] | null =>
  listOf(data, "id", "givenName", "familyName", "scratchUrl", "projectTitle");
