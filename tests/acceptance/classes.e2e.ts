import { expect, test } from "./fixtures.ts";
import { heading, openInApp } from "./pages.ts";
import { saveTemplate, sharedWorkspace } from "./workspace.ts";

const BAD_LINE = 4;

// Eight lines as a spreadsheet copies them. One has a link that is not a
// Scratch project.
const LINES = Array.from({ length: 8 }, (_, index) => {
  const line = index + 1;
  const link =
    line === BAD_LINE
      ? "https://example.test/projects/1"
      : `https://scratch.mit.edu/projects/${String(900_000 + line)}`;
  return [`Pupil${String(line)}`, "Example", link, `Maze ${String(line)}`].join(
    "\t",
  );
});

test(
  "names the bad line of a pasted class and saves the rest",
  { tag: "@M3.1" },
  async ({ as, page, signIn }) => {
    const owner = await as("owner-a");
    const id = await sharedWorkspace(owner, await as("issuer-b"));
    const template = await saveTemplate(owner, id, {
      name: "Class template",
      html: "<p data-fit>{{student_name}}</p>",
    });

    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${id}/classes`);
    await expect(heading(page, "Classes")).toBeVisible();
    await page.getByLabel("Course name").fill("Scratch for beginners");
    await page.getByLabel("Teacher name").fill("Terry Teacher");
    await page.getByLabel("Certificate date").fill("2026-12-01");
    await page.getByLabel("Template").selectOption(template.id);
    await page.getByRole("button", { name: "Create class" }).click();
    const students = page.getByLabel("Students from your spreadsheet");
    await students.fill(LINES.join("\n"));
    await expect(
      page.getByText(
        `Line ${String(BAD_LINE)}: the Scratch link must look like`,
      ),
    ).toBeVisible();
    await expect(page.getByText(/^Line \d+:/)).toHaveCount(1);
    await expect(page.getByText("Preview: 7 students ready")).toBeVisible();

    await page.getByRole("button", { name: "Save students" }).click();
    await expect(page.getByText(/^Saved 7 students\./)).toBeVisible();
    await expect(students).toHaveValue(LINES[BAD_LINE - 1]!);
    const saved = page.getByRole("table", { name: "Students (7)" });
    await expect(saved).toBeVisible();
    await expect(saved.getByText("Pupil8")).toBeVisible();
    await expect(
      saved.getByText(`Pupil${String(BAD_LINE)}`, { exact: true }),
    ).toHaveCount(0);
  },
);
