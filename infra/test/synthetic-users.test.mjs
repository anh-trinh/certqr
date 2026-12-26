import { expect, test } from "vitest";
import {
  createUsers,
  deleteUsers,
  PARAMETER_NAME,
} from "../scripts/synthetic-users.mjs";

const EMAILS = [
  "owner-a@example.test",
  "issuer-b@example.test",
  "other-c@example.test",
  "unverified-d@example.test",
];

function awsError(code) {
  return Object.assign(new Error(code), { code });
}

// Answers as AWS does, and keeps every call for the assertions.
function fakeAws({ poolName = "certqr-dev-staff", users = [], fail } = {}) {
  const calls = [];
  const aws = async (service, operation, input) => {
    calls.push({ operation, input });
    if (fail?.operation === operation) throw awsError(fail.code);
    switch (operation) {
      case "describe-stacks":
        return {
          Stacks: [
            {
              Outputs: [
                { OutputKey: "UserPoolId", OutputValue: "pool-1" },
                { OutputKey: "UserPoolClientId", OutputValue: "client-1" },
              ],
            },
          ],
        };
      case "describe-user-pool":
        return { UserPool: { Name: poolName } };
      case "admin-create-user":
        return { User: { Username: `id-of-${input.Username}` } };
      case "list-users":
        return {
          Users: users
            .filter((email) => input.Filter === `email = "${email}"`)
            .map((email) => ({ Username: `id-of-${email}` })),
        };
      default:
        return {};
    }
  };
  const inputsOf = (operation) =>
    calls.filter((call) => call.operation === operation).map((c) => c.input);
  return { aws, calls, inputsOf };
}

test("creates four users without sending an email", async () => {
  const { aws, inputsOf } = fakeAws();

  await createUsers(aws);

  const created = inputsOf("admin-create-user");
  expect(created.map((input) => input.Username)).toEqual(EMAILS);
  for (const input of created) {
    expect(input.UserPoolId).toBe("pool-1");
    expect(input.MessageAction).toBe("SUPPRESS");
  }
});

test("leaves only unverified-d with an unverified email", async () => {
  const { aws, inputsOf } = fakeAws();

  await createUsers(aws);

  const verified = inputsOf("admin-create-user").map(
    (input) =>
      input.UserAttributes.find(
        (attribute) => attribute.Name === "email_verified",
      ).Value,
  );
  expect(verified).toEqual(["true", "true", "true", "false"]);
});

test("gives each user its own permanent password and stores them encrypted", async () => {
  const { aws, inputsOf } = fakeAws();

  await createUsers(aws);

  const set = inputsOf("admin-set-user-password");
  expect(set.map((input) => input.Username)).toEqual(
    EMAILS.map((email) => `id-of-${email}`),
  );
  expect(set.every((input) => input.Permanent)).toBe(true);
  expect(new Set(set.map((input) => input.Password)).size).toBe(4);
  for (const { Password } of set) {
    // The pool's default policy.
    expect(Password).toMatch(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w]).{30,}$/,
    );
  }

  const [stored] = inputsOf("put-parameter");
  expect(stored).toMatchObject({
    Name: PARAMETER_NAME,
    Type: "SecureString",
    Overwrite: true,
  });
  expect(JSON.parse(stored.Value)).toEqual(
    Object.fromEntries(
      EMAILS.map((email, index) => [
        email.split("@")[0],
        { email, password: set[index].Password },
      ]),
    ),
  );
});

test("reports what it did without a password", async () => {
  const { aws, inputsOf } = fakeAws();

  const summary = await createUsers(aws);

  expect(summary).toContain("4 users");
  for (const { Password } of inputsOf("admin-set-user-password")) {
    expect(summary).not.toContain(Password);
  }
});

test.each([createUsers, deleteUsers])(
  "%o refuses a pool that is not for dev and changes nothing",
  async (command) => {
    const { aws, calls } = fakeAws({ poolName: "certqr-prod-staff" });

    await expect(command(aws)).rejects.toThrow("certqr-prod-staff");

    expect(calls.map((call) => call.operation)).toEqual([
      "describe-stacks",
      "describe-user-pool",
    ]);
  },
);

test("says to delete first when the users exist already", async () => {
  const { aws, inputsOf } = fakeAws({
    fail: { operation: "admin-create-user", code: "UsernameExistsException" },
  });

  await expect(createUsers(aws)).rejects.toThrow("delete");

  expect(inputsOf("put-parameter")).toEqual([]);
});

test("deletes the users that exist and the stored passwords", async () => {
  const { aws, inputsOf } = fakeAws({ users: [EMAILS[0], EMAILS[3]] });

  await deleteUsers(aws);

  expect(inputsOf("admin-delete-user")).toEqual([
    { UserPoolId: "pool-1", Username: `id-of-${EMAILS[0]}` },
    { UserPoolId: "pool-1", Username: `id-of-${EMAILS[3]}` },
  ]);
  expect(inputsOf("delete-parameter")).toEqual([{ Name: PARAMETER_NAME }]);
});

test("a delete with nothing stored still succeeds", async () => {
  const { aws } = fakeAws({
    fail: { operation: "delete-parameter", code: "ParameterNotFound" },
  });

  await expect(deleteUsers(aws)).resolves.toContain("0 users");
});

test("a delete that is refused is not reported as done", async () => {
  const { aws } = fakeAws({
    fail: { operation: "delete-parameter", code: "AccessDeniedException" },
  });

  await expect(deleteUsers(aws)).rejects.toThrow("AccessDeniedException");
});
