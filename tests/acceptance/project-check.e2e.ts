import { expect, test, type Call } from "./fixtures.ts";
import { heading, openInApp } from "./pages.ts";
import { saveTemplate, sharedWorkspace } from "./workspace.ts";

const LINK = "https://scratch.mit.edu/projects/900101";
const NEW_LINK = "https://scratch.mit.edu/projects/900102";
const TICK = "This project is shared and belongs to this student";

async function classWithOneStudent(owner: Call, workspaceId: string) {
  const template = await saveTemplate(owner, workspaceId, {
    name: "Project check template",
    html: "<p data-fit>{{student_name}}</p>",
  });
  const classes = `/workspaces/${workspaceId}/classes`;
  const made = await owner<{ id: string }>("POST", classes, {
    name: "Project check",
    teacherName: "Terry Teacher",
    issueDate: "2026-12-01",
    templateId: template.id,
    templateVersion: template.version,
  });
  expect(made.status).toBe(201);
  const students = `${classes}/${made.body.id}/students`;
  const added = await owner("POST", students, {
    rows: [
      {
        givenName: "Pupil",
        familyName: "Example",
        scratchUrl: LINK,
        projectTitle: "Maze",
      },
    ],
  });
  expect(added.status).toBe(201);
  return { id: made.body.id, students };
}

test(
  "asks for a new confirmation after the link changes, and loads nothing from Scratch before a click",
  { tag: "@M3.2" },
  async ({ as, page, signIn }) => {
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    const { id, students } = await classWithOneStudent(owner, workspaceId);
    const listed = await owner<{ items: { id: string }[] }>("GET", students);
    const student = `${students}/${listed.body.items[0]!.id}`;

    const toScratch: string[] = [];
    page.on("request", (sent) => {
      const { hostname } = new URL(sent.url());
      if (/(^|\.)scratch\.mit\.edu$/.test(hostname)) {
        toScratch.push(sent.url());
      }
    });
    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${workspaceId}/classes/${id}`);
    await expect(page.getByText("0 of 1 rows confirmed.")).toBeVisible();
    expect(toScratch).toEqual([]);

    // The fixture aborts the player's request, so Scratch is never reached.
    await page
      .getByRole("button", { name: "Check project of Pupil Example" })
      .click();
    await expect(page.locator("iframe")).toHaveCount(1);
    await expect.poll(() => toScratch).toContain(`${LINK}/embed`);
    // Not check(): the tick changes only after the server has saved it.
    await page.getByLabel(TICK).click();
    await expect(page.getByLabel(TICK)).toBeChecked();
    await expect(page.getByText("1 of 1 rows confirmed.")).toBeVisible();

    const edited = await owner("PATCH", student, {
      givenName: "Pupil",
      familyName: "Example",
      scratchUrl: NEW_LINK,
      projectTitle: "Maze",
    });
    expect(edited.status).toBe(200);
    // What was seen is the old link, so it cannot be confirmed.
    const stale = await owner("PUT", `${student}/confirmation`, {
      scratchUrl: LINK,
      projectTitle: "Maze",
    });
    expect(stale.status).toBe(409);

    await openInApp(page, `/workspaces/${workspaceId}/classes`);
    await expect(heading(page, "Classes")).toBeVisible();
    await openInApp(page, `/workspaces/${workspaceId}/classes/${id}`);
    await expect(page.getByText("0 of 1 rows confirmed.")).toBeVisible();
    await expect(
      page.getByText("Certificates cannot be issued yet."),
    ).toBeVisible();
  },
);
