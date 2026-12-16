// Thirty characters, as the API's default: a layout that holds it holds most
// real names.
export const DEFAULT_LONG_NAME = "Alexandria Montgomery-Fitzwill";
export const MAX_LONG_NAME_LENGTH = 60;

// Fake data for the quick preview. The exact preview uses the API's own set, so
// these need not match it: the quick preview is labelled as approximate.
export function sampleValues(longName: string): Record<string, string> {
  return {
    student_name: longName,
    course_name: "Creative Coding with Scratch",
    project_title: "Space Maze Adventure",
    skills: "Loops, events and variables",
    teacher_name: "Alex Rivers",
    org_name: "Sample Coding Club",
    issue_date: "16 December 2026",
    cert_id: "CQ-PREVIEW-0001",
  };
}
