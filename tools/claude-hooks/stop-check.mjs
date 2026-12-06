import { spawnSync } from "node:child_process";
import path from "node:path";
import { json } from "node:stream/consumers";

const BLOCK = 2;

export function decideStop(input, checkExitCode) {
  // Block only once, so a check that stays red cannot loop for ever.
  if (input?.stop_hook_active === true) return 0;
  return checkExitCode === 0 ? 0 : BLOCK;
}

async function main() {
  // Unreadable input must not skip the check.
  const input = await json(process.stdin).catch((error) => {
    console.error(`stop hook: unreadable input: ${error.message}`);
    return {};
  });
  if (input?.stop_hook_active === true) return 0;

  const check = spawnSync(process.execPath, ["tools/check.mjs", "--fast"], {
    // check.mjs uses relative paths, and a hook can start in any directory.
    cwd: path.resolve(import.meta.dirname, "../.."),
    encoding: "utf8",
  });
  const exitCode = decideStop(input, check.status ?? 1);
  if (exitCode !== 0) {
    process.stderr.write(
      `${check.stdout ?? ""}${check.stderr ?? ""}${check.error?.message ?? ""}`,
    );
  }
  return exitCode;
}

if (import.meta.main) {
  process.exitCode = await main();
}
