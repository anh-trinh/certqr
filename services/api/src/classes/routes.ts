import type { Logger } from "@aws-lambda-powertools/logger";
import {
  Created,
  NoContent,
  type ApiEvent,
  type Route,
} from "../http/http-handler.ts";
import { jsonBody } from "../http/json-body.ts";
import { DomainError } from "../shared/domain/errors.ts";
import { workspaceGuard } from "../workspaces/access.ts";
import type { MembershipReader } from "../workspaces/domain/repository.ts";
import type { TemplateRepository } from "../templates/domain/repository.ts";
import { parseNewClass, type ClassRecord } from "./domain/class.ts";
import type { ClassRepository } from "./domain/repository.ts";
import {
  parseNewStudents,
  parseSeenProject,
  parseStudentEdit,
  type Student,
} from "./domain/student.ts";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ClassDependencies {
  classes: ClassRepository;
  templates: Pick<TemplateRepository, "find">;
  memberships: MembershipReader;
  logger: Logger;
  newId: () => string;
  now: () => Date;
}

// The caller chooses these, so they are checked before they reach a key.
function pathId(event: ApiEvent, name: string): string {
  const value = event.pathParameters?.[name] ?? "";
  if (!ID.test(value)) throw new DomainError("not-found");
  return value;
}

function classView({
  id,
  name,
  teacherName,
  issueDate,
  templateId,
  templateVersion,
}: ClassRecord) {
  return { id, name, teacherName, issueDate, templateId, templateVersion };
}

function studentView(student: Student) {
  const { id, givenName, familyName, scratchUrl, projectTitle } = student;
  const { confirmation } = student;
  return {
    id,
    givenName,
    familyName,
    scratchUrl,
    projectTitle,
    ...(confirmation && { confirmation }),
  };
}

// Logs carry counts and IDs, never a name, a link or a title (APP 3).
export function classRoutes({
  classes,
  templates,
  memberships,
  logger,
  newId,
  now,
}: ClassDependencies): Record<string, Route> {
  const guard = workspaceGuard(memberships, logger);

  // A class of another workspace is not found, the same as a missing one.
  async function ownClass(event: ApiEvent, workspaceId: string) {
    const found = await classes.find(workspaceId, pathId(event, "classId"));
    if (!found) throw new DomainError("not-found");
    return found;
  }

  const create: Route = async (event) => {
    const { workspaceId } = await guard(event, "classes:create");
    const draft = parseNewClass(jsonBody(event));
    const template = await templates.find(
      workspaceId,
      draft.templateId,
      draft.templateVersion,
    );
    if (!template) throw new DomainError("invalid");
    const record = {
      ...draft,
      id: newId(),
      workspaceId,
      createdAt: now().toISOString(),
    };
    await classes.create(record);
    logger.info("class_created", { classId: record.id });
    return new Created({ id: record.id });
  };

  const list: Route = async (event) => {
    const { workspaceId } = await guard(event, "classes:list");
    return { items: (await classes.list(workspaceId)).map(classView) };
  };

  const read: Route = async (event) => {
    const { workspaceId } = await guard(event, "classes:list");
    return classView(await ownClass(event, workspaceId));
  };

  const listStudents: Route = async (event) => {
    const { workspaceId } = await guard(event, "students:list");
    const { id } = await ownClass(event, workspaceId);
    return { items: (await classes.listStudents(id)).map(studentView) };
  };

  const addStudents: Route = async (event) => {
    const { workspaceId } = await guard(event, "students:edit");
    const { id: classId } = await ownClass(event, workspaceId);
    const existing = await classes.listStudents(classId);
    const rows = parseNewStudents(jsonBody(event), existing);
    // shortcut: the cap is read then written, so two saves at once could pass
    // it; the issue step checks the class again.
    await classes.addStudents(
      classId,
      rows.map((row) => ({ ...row, id: newId(), status: "pending" })),
    );
    logger.info("students_added", { classId, count: rows.length });
    return new Created({ added: rows.length });
  };

  const editStudent: Route = async (event) => {
    const { workspaceId } = await guard(event, "students:edit");
    const { id: classId } = await ownClass(event, workspaceId);
    const studentId = pathId(event, "studentId");
    const others = (await classes.listStudents(classId)).filter(
      ({ id }) => id !== studentId,
    );
    const row = parseStudentEdit(jsonBody(event), others);
    await classes.updateStudent(classId, studentId, row);
    logger.info("student_edited", { classId, studentId });
    return { id: studentId, ...row };
  };

  // The confirmation routes show a name on screen, so they need "rows:check".
  async function studentOf(event: ApiEvent) {
    const { workspaceId, sub } = await guard(event, "rows:check");
    const { id: classId } = await ownClass(event, workspaceId);
    return { classId, studentId: pathId(event, "studentId"), sub };
  }

  const confirm: Route = async (event) => {
    const { classId, studentId, sub } = await studentOf(event);
    const seen = parseSeenProject(jsonBody(event));
    await classes.confirmStudent(classId, studentId, seen, {
      by: sub,
      at: now().toISOString(),
    });
    logger.info("student_confirmed", { classId, studentId });
    return new NoContent();
  };

  const unconfirm: Route = async (event) => {
    const { classId, studentId } = await studentOf(event);
    await classes.unconfirmStudent(classId, studentId);
    logger.info("student_unconfirmed", { classId, studentId });
    return new NoContent();
  };

  const removeStudent: Route = async (event) => {
    const { workspaceId } = await guard(event, "students:edit");
    const { id: classId } = await ownClass(event, workspaceId);
    const studentId = pathId(event, "studentId");
    await classes.removeStudent(classId, studentId);
    logger.info("student_removed", { classId, studentId });
    return new NoContent();
  };

  const root = "/api/workspaces/{workspaceId}/classes";
  return {
    [`POST ${root}`]: create,
    [`GET ${root}`]: list,
    [`GET ${root}/{classId}`]: read,
    [`GET ${root}/{classId}/students`]: listStudents,
    [`POST ${root}/{classId}/students`]: addStudents,
    [`PATCH ${root}/{classId}/students/{studentId}`]: editStudent,
    [`DELETE ${root}/{classId}/students/{studentId}`]: removeStudent,
    [`PUT ${root}/{classId}/students/{studentId}/confirmation`]: confirm,
    [`DELETE ${root}/{classId}/students/{studentId}/confirmation`]: unconfirm,
  };
}
