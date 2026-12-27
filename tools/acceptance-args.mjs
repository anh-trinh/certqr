import { parseArgs } from "node:util";

const USAGE =
  "Usage: node tools/acceptance.mjs --base https://<host> --tag @M1.2";
const TAG = /^@M\d+(\.\d+)?$/;

function originOf(base) {
  const url = globalThis.URL.parse(base ?? "");
  if (!url || url.href !== `${url.origin}/`) throw new Error(USAGE);
  // The tests send passwords and tokens, so plain http stays on this computer.
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error(USAGE);
  }
  return url.origin;
}

function parse(args) {
  try {
    const options = { base: { type: "string" }, tag: { type: "string" } };
    return parseArgs({ args, options }).values;
  } catch (error) {
    throw new Error(USAGE, { cause: error });
  }
}

export function readArgs(args) {
  const { base, tag } = parse(args);
  if (!TAG.test(tag ?? "")) throw new Error(USAGE);
  // "@M1" also takes "@M1.6", but "@M1.1" does not take "@M1.10".
  return { base: originOf(base), grep: `${tag.replace(".", "\\.")}(?!\\d)` };
}
