import { expect, test } from "./fixtures.ts";
import { openInApp } from "./pages.ts";
import { mappedCharacters, pageCount } from "./pdf.ts";
import { confirmedClass, sharedWorkspace } from "./workspace.ts";

const PUPILS = [
  { givenName: "Đức", familyName: "Đặng" },
  { givenName: "Hương", familyName: "Nguyễn" },
  { givenName: "Ngọc", familyName: "Trần" },
  { givenName: "Quỳnh", familyName: "Phạm" },
  { givenName: "Thảo", familyName: "Lê" },
];
const HTML =
  "<p data-fit style=\"font-family: 'Be Vietnam Pro'\">{{student_name}}</p>";
const CONSENT = { consent: true, consentVersion: "2026-12-27" };
const RENDER_TIMEOUT_MS = 180_000;
const LINK_MS = 300_000;

interface File {
  url: string;
  fileName: string;
}

test(
  "downloads a class of five and refuses an expired link",
  { tag: "@M3.4" },
  async ({ as, page, request, signIn }) => {
    test.setTimeout(RENDER_TIMEOUT_MS + LINK_MS + 90_000);
    const owner = await as("owner-a");
    const workspaceId = await sharedWorkspace(owner, await as("issuer-b"));
    const { id, issue } = await confirmedClass(
      owner,
      workspaceId,
      PUPILS,
      HTML,
    );
    const issued = await owner<{ jobId: string }>("POST", issue, CONSENT);
    expect(issued.status).toBe(201);

    // The page reads the job, which starts the class PDF.
    await signIn(page, "owner-a");
    await openInApp(page, `/workspaces/${workspaceId}/classes/${id}`);
    await expect(
      page.getByRole("link", { name: "class-certificates.pdf" }),
    ).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
    await expect(page.getByText(/links stop working at/)).toBeVisible();

    const job = `/workspaces/${workspaceId}/issue-jobs/${issued.body.jobId}`;
    const { body } = await owner<{ pdf: File; images: File[] }>(
      "GET",
      `${job}/downloads`,
    );
    const linkedAt = Date.now();
    expect(body.images.map((image) => image.fileName)).toEqual([
      "Duc-D.png",
      "Huong-N.png",
      "Ngoc-T.png",
      "Quynh-P.png",
      "Thao-L.png",
    ]);

    const png = await request.get(body.images[0]!.url);
    expect(png.headers()["content-disposition"]).toContain("Duc-D.png");
    expect((await png.body()).subarray(1, 4).toString()).toBe("PNG");

    const pdf = await (await request.get(body.pdf.url)).body();
    expect(pageCount(pdf)).toBe(PUPILS.length);
    const letters = mappedCharacters(pdf);
    for (const letter of "ĐứươọầỳảễặạH") {
      expect(letters, `letter ${letter}`).toContain(letter);
    }

    // A little past the expiry, for any difference between the two clocks.
    await page.waitForTimeout(linkedAt + LINK_MS + 15_000 - Date.now());
    expect((await request.get(body.pdf.url)).status()).toBe(403);
  },
);
