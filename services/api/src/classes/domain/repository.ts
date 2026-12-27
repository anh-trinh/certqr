import type { ClassRecord } from "./class.ts";
import type { StudentRow } from "./parse.ts";
import type { Student } from "./student.ts";

export interface ClassRepository {
  create(record: ClassRecord): Promise<void>;
  find(workspaceId: string, classId: string): Promise<ClassRecord | undefined>;
  list(workspaceId: string): Promise<ClassRecord[]>;
  // Students that are not removed.
  listStudents(classId: string): Promise<Student[]>;
  // All or none; an ID that exists already rejects with a conflict.
  addStudents(classId: string, students: Student[]): Promise<void>;
  // Only a pending student: rejects with not-found if absent, conflict if issued.
  updateStudent(
    classId: string,
    studentId: string,
    row: StudentRow,
  ): Promise<void>;
  // Erases the names and the link, keeps the ID and status "removed".
  removeStudent(classId: string, studentId: string): Promise<void>;
}
