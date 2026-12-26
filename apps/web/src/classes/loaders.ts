import { hasStrings, listOf } from "../api.ts";

export const readClasses = (data: unknown) =>
  listOf(data, "id", "name", "teacherName", "issueDate");
export const readClass = (data: unknown) =>
  hasStrings(data, "name", "teacherName", "issueDate") ? data : null;
export const readStudents = (data: unknown) =>
  listOf(data, "id", "givenName", "familyName", "scratchUrl", "projectTitle");
