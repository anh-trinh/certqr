// Text an editor copies into an AI tool they choose. The app calls no AI
// service (ADR 0015). The lists below are copies of the checker's and the
// house fonts, which the web bundle cannot import; prompt.test.ts fails if
// they differ.
export const PROMPT_FIELDS = [
  "cert_id",
  "course_name",
  "issue_date",
  "org_logo",
  "org_name",
  "project_title",
  "qr_code",
  "skills",
  "student_name",
  "teacher_name",
] as const;
export const PROMPT_FONTS = ["Baloo 2", "Be Vietnam Pro", "Nunito"] as const;

export const FALLBACK_COLOUR = "#1d4ed8";
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

export interface PromptOptions {
  theme: string;
  colourA: string;
  colourB: string;
  title: string;
  course: string;
}

export interface PromptFinding {
  code: string;
  fix: string;
  detail?: string;
}

// One plain instruction for each fix the checker can offer.
export const FIX_INSTRUCTIONS: Record<string, string> = {
  "add-a4-page": "Add @page { size: A4 landscape; } to the style sheet.",
  "remove-field": "Remove the field that is not on the list of fields.",
  "add-student-name":
    "Show the student name once, as {{student_name}}, in an element with the attribute data-fit.",
  "add-data-fit":
    "Add the attribute data-fit to every element that holds {{student_name}}.",
  "add-qr-bottom-right":
    'Add <img src="{{qr_code}}"> at the bottom right, 28 mm wide and 28 mm high.',
  "resize-qr": "Make the QR code image at least 28 mm wide and 28 mm high.",
  "embed-as-data":
    "Do not load anything from another site. Draw it with CSS or SVG inside the file.",
  "accept-removal":
    "This part was removed because it is not allowed. Rebuild it using plain HTML and CSS.",
  "use-house-font": `Use only these fonts: ${PROMPT_FONTS.join(", ")}.`,
};

const colourOf = (value: string) =>
  HEX_COLOUR.test(value.trim()) ? value.trim() : FALLBACK_COLOUR;

// Blank options are left out, so the prompt has no empty lines to puzzle over.
const line = (label: string, value: string) =>
  value.trim() ? [`${label}: ${value.trim()}`] : [];

export function buildPrompt(options: PromptOptions): string {
  const fields = PROMPT_FIELDS.map((field) => `- {{${field}}}`);
  return [
    "Write one complete HTML file for a printed certificate that a coding class awards to children.",
    "",
    "Look:",
    ...line("Theme", options.theme),
    `Main colour: ${colourOf(options.colourA)}`,
    `Second colour: ${colourOf(options.colourB)}`,
    ...line("Title", options.title),
    ...line("Course", options.course),
    "Keep the text large, friendly and easy to read, with strong contrast.",
    "",
    "Fields. Put each one in the page exactly as written, with the double braces:",
    ...fields,
    "- Show {{student_name}} once, in an element with the attribute data-fit.",
    '- Show the QR code as <img src="{{qr_code}}">, 28 mm wide and 28 mm high, at the bottom right.',
    '- Show the logo as <img src="{{org_logo}}">.',
    "- Do not invent any other field.",
    "",
    "Rules:",
    "- Page: put @page { size: A4 landscape; } in the style sheet.",
    "- Keep every part of the design at least 10 mm from the page edge.",
    `- Fonts: use only ${PROMPT_FONTS.join(", ")}, by name, with no font files or links.`,
    "- No JavaScript. No external resources: no links to other sites, no remote images, no @import.",
    "- Put all the CSS in one <style> element.",
    "",
    "Reply with the HTML file only.",
  ].join("\n");
}

function describe(finding: PromptFinding): string {
  const instruction =
    FIX_INSTRUCTIONS[finding.fix] ?? `Fix the problem "${finding.code}".`;
  const detail = finding.detail ? ` (${finding.detail})` : "";
  return `- ${finding.code}${detail}: ${instruction}`;
}

// A longer fence than any run of backticks in the HTML, so it cannot close early.
const fenceFor = (html: string) =>
  "`".repeat(
    Math.max(3, ...[...html.matchAll(/`+/g)].map((m) => m[0].length + 1)),
  );

export function buildFixPrompt(
  html: string,
  findings: PromptFinding[],
): string {
  const fence = fenceFor(html);
  return [
    "The HTML file below is a certificate template. A checker found these problems:",
    ...findings.map(describe),
    "",
    "Fix every problem. Change nothing else about the design. Keep every {{field}} as written.",
    "Reply with one corrected HTML file only.",
    "",
    `${fence}html`,
    html,
    fence,
  ].join("\n");
}
