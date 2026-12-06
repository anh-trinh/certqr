import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { json } from "node:stream/consumers";

const EXTENSIONS = new Set(
  ".cjs .css .html .js .json .jsx .md .mjs .ts .tsx .yaml .yml".split(" "),
);

export function shouldFormat(filePath, projectDir) {
  if (typeof filePath !== "string") return false;
  const relative = path.relative(
    projectDir,
    path.resolve(projectDir, filePath),
  );
  const [top] = relative.split(path.sep);
  // path.relative stays absolute when the file is on another Windows drive.
  if (path.isAbsolute(relative) || top === "..") return false;
  if (top.toLowerCase() === ".handbook") return false;
  return EXTENSIONS.has(path.extname(relative).toLowerCase());
}

async function main() {
  const projectDir = path.resolve(import.meta.dirname, "../..");
  const input = await json(process.stdin);
  const filePath = input?.tool_input?.file_path;
  if (!shouldFormat(filePath, projectDir)) return;

  // Imported here so a missing install is reported below instead of crashing.
  const prettier = await import("prettier");
  // The Node API does not apply .prettierignore by itself.
  const { ignored } = await prettier.getFileInfo(filePath, {
    ignorePath: path.join(projectDir, ".prettierignore"),
  });
  if (ignored) return;

  const source = await readFile(filePath, "utf8");
  const config = await prettier.resolveConfig(filePath);
  const formatted = await prettier.format(source, {
    ...config,
    filepath: filePath,
  });
  if (formatted !== source) await writeFile(filePath, formatted);
}

// A formatting problem is reported but never blocks the edit.
if (import.meta.main) {
  await main().catch((error) => console.error(`format hook: ${error.message}`));
}
