import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// Calls the AWS CLI. The input goes through a private file and not through the
// arguments, because other processes can read those and it may hold a password.
// An error carries the AWS code only: the CLI's own message can repeat input.
export function awsCli(region, execute = run) {
  return async (service, operation, input) => {
    const folder = await mkdtemp(join(tmpdir(), "certqr-aws-"));
    try {
      const file = join(folder, "input.json");
      await writeFile(file, JSON.stringify(input), { mode: 0o600 });
      const { stdout } = await execute("aws", [
        service,
        operation,
        "--cli-input-json",
        `file://${file}`,
        "--region",
        region,
        "--output",
        "json",
      ]);
      return stdout.trim() === "" ? {} : JSON.parse(stdout);
    } catch (error) {
      const code =
        /An error occurred \((\w+)\)/.exec(error.stderr ?? "")?.[1] ??
        error.code;
      throw Object.assign(
        new Error(`aws ${service} ${operation} failed: ${String(code)}`),
        { code },
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };
}
