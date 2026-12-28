export interface CertificateData {
  givenName: string;
  familyName: string;
  projectTitle: string;
  className: string;
  teacherName: string;
  // ISO date, yyyy-mm-dd.
  issueDate: string;
  orgName: string;
}

const DATE = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

// The fields of docs/requirements.md. No QR code, logo or skills are stored
// yet, so fill() leaves them empty.
export function certificateValues(
  certificateId: string,
  data: CertificateData,
): Record<string, string> {
  return {
    student_name: `${data.givenName} ${data.familyName}`.trim(),
    course_name: data.className,
    project_title: data.projectTitle,
    teacher_name: data.teacherName,
    org_name: data.orgName,
    issue_date: DATE.format(new Date(data.issueDate)),
    cert_id: certificateId,
  };
}
