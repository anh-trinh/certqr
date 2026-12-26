import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { awsCli } from "../scripts/aws-cli.mjs";

const SECRET = "fake-password-1!";
const fileIn = (args) =>
  args[args.indexOf("--cli-input-json") + 1].replace("file://", "");

test("passes the input in a file that is gone afterwards", async () => {
  let args;
  let input;
  const aws = awsCli("ap-southeast-2", async (_command, given) => {
    args = given;
    input = JSON.parse(readFileSync(fileIn(given), "utf8"));
    return { stdout: '{"User":{"Username":"u-1"}}' };
  });

  const output = await aws("cognito-idp", "admin-set-user-password", {
    Password: SECRET,
  });

  expect(output).toEqual({ User: { Username: "u-1" } });
  expect(input).toEqual({ Password: SECRET });
  expect(args.join(" ")).not.toContain(SECRET);
  expect(existsSync(fileIn(args))).toBe(false);
});

test("gives an empty answer for an operation that returns none", async () => {
  const aws = awsCli("ap-southeast-2", async () => ({ stdout: "" }));

  await expect(aws("ssm", "delete-parameter", {})).resolves.toEqual({});
});

test("keeps the AWS code of a failure and drops the message", async () => {
  let file;
  const aws = awsCli("ap-southeast-2", async (_command, args) => {
    file = fileIn(args);
    throw Object.assign(new Error(`Command failed: ${SECRET}`), {
      code: 254,
      stderr: `An error occurred (InvalidPasswordException) when calling: ${SECRET}`,
    });
  });

  const error = await aws("cognito-idp", "admin-set-user-password", {}).catch(
    (caught) => caught,
  );

  expect(error.code).toBe("InvalidPasswordException");
  expect(`${error.message} ${String(error.stack)}`).not.toContain(SECRET);
  expect(existsSync(file)).toBe(false);
});

test("names the cause when the AWS CLI is not installed", async () => {
  const aws = awsCli("ap-southeast-2", async () => {
    throw Object.assign(new Error("spawn aws ENOENT"), { code: "ENOENT" });
  });

  await expect(aws("ssm", "delete-parameter", {})).rejects.toThrow("ENOENT");
});
