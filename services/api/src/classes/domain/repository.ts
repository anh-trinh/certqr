import type { ClassRecord } from "./class.ts";
import type { StudentRow } from "./parse.ts";
import type { Confirmation, SeenProject, Student } from "./student.ts";

export interface ClassRepository {
  create(record: ClassRecord): Promise<void>;
  find(workspaceId: string, classId: string): Promise<ClassRecord | undefined>;
  list(workspaceId: string): Promise<ClassRecord[]>;
  // Students that are not removed.
  listStudents(classId: string): Promise<Student[]>;
  // All or none; an ID that exists already rejects with a conflict.
  addStudents(classId: string, students: Student[]): Promise<void>;
  // Only a pending student: rejects with not-found if absent, conflict if issued.
  // A new link or title removes the confirmation.
  updateStudent(
    classId: string,
    studentId: string,
    row: StudentRow,
  ): Promise<void>;
  // Conflict if the link or title is no longer the one that was seen.
  confirmStudent(
    classId: string,
    studentId: string,
    seen: SeenProject,
    confirmation: Confirmation,
  ): Promise<void>;
  unconfirmStudent(classId: string, studentId: string): Promise<void>;
  // Erases the names and the link, keeps the ID and status "removed".
  removeStudent(classId: string, studentId: string): Promise<void>;
}

export interface IssueJob {
  id: string;
  workspaceId: string;
  classId: string;
  // What the issuer of this request accepted, for the students it moves.
  consent: { version: string; by: string; at: string };
}

export interface JobTask {
  certificateId: string;
  state: "pending" | "done" | "failed";
}

export interface IssueRepository {
  // A class has one job: returns the one it has, else records this one.
  startJob(
    workspaceId: string,
    classId: string,
    job: { jobId: string; consentVersion: string; by: string; at: string },
  ): Promise<string>;
  // Moves a confirmed student to its certificate ID and adds the task. Does
  // nothing if the student changed or moved since it was read.
  assign(job: IssueJob, student: Student, certificateId: string): Promise<void>;
  tasks(jobId: string): Promise<JobTask[]>;
  // queuedAt is when the job was last issued.
  job(
    jobId: string,
  ): Promise<{ workspaceId: string; queuedAt: string } | undefined>;
}

export type IssueQueue = (
  messages: { jobId: string; certificateId: string }[],
) => Promise<void>;
