import { expect, test } from "./fixtures.ts";
import { allowCopying, heading, press, tabTo } from "./pages.ts";
import { requireRoom } from "./workspace.ts";

const card = { tag: "@M1.6" };

test(
  "M1-03 M1-06 M1-07 U-01 U-02 creates, invites and accepts with the keyboard",
  card,
  async ({ accounts, as, newPage, page, signIn }, { project }) => {
    await requireRoom(await as("owner-a"));
    const name = `Keyboard in ${project.name}`;

    await allowCopying(page);
    await signIn(page, "owner-a");
    await expect(heading(page, "Your workspaces")).toBeFocused();
    await tabTo(page, page.getByLabel("Workspace name"));
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await expect(heading(page, name)).toBeFocused();
    await expect(page.getByText("Your role: owner")).toBeVisible();

    await tabTo(page, page.getByLabel("Email address"));
    await page.keyboard.type(accounts["issuer-b"].email);
    await tabTo(page, page.getByLabel("Role"));
    await page.keyboard.type("issuer");
    await expect(page.getByLabel("Role")).toHaveValue("issuer");
    await press(page, "Create invite link");
    const field = page.getByLabel("Invite link");
    await expect(field).toBeFocused();
    const link = await field.inputValue();
    await press(page, "Copy link");
    await expect(page.getByText("Link copied.")).toBeVisible();

    const invited = await newPage();
    await invited.goto(link);
    await signIn(invited, "issuer-b");
    await expect(heading(invited, "Join a workspace")).toBeFocused();
    await press(invited, "Accept invite");
    await expect(invited.getByText("You joined the workspace.")).toBeVisible();
    await press(invited, "Go to your workspaces");
    await invited.getByRole("link", { name }).focus();
    await invited.keyboard.press("Enter");
    await expect(heading(invited, name)).toBeFocused();
    await expect(invited.getByText("Your role: issuer")).toBeVisible();
    await expect(heading(invited, "Invite a person")).toBeHidden();

    await invited.goto(link);
    await signIn(invited, "issuer-b");
    await press(invited, "Accept invite");
    await expect(invited.getByRole("alert")).toHaveText(
      /^This invite cannot be accepted\./,
    );
  },
);
