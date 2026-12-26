// Usage: node infra/scripts/test-users.mjs create|delete
// Uses the AWS CLI's credentials. Never prints a password.
import { config } from "../lib/config.ts";
import { awsCli } from "./aws-cli.mjs";
import { createUsers, deleteUsers } from "./synthetic-users.mjs";

const commands = new Map([
  ["create", createUsers],
  ["delete", deleteUsers],
]);
const command = commands.get(process.argv[2]);
if (!command) {
  console.error("Usage: node infra/scripts/test-users.mjs create|delete");
  process.exit(2);
}
try {
  console.log(await command(awsCli(config.region)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
