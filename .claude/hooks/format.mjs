// PostToolUse hook: formats the file Claude just edited with the project's Prettier.
// Never blocks Claude: always exits 0, stays silent if Prettier isn't installed yet.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(raw || "{}");
    const file = input?.tool_input?.file_path;
    const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const prettier = path.join(root, "node_modules", ".bin", "prettier");
    if (!file || !existsSync(file) || !existsSync(prettier)) return;
    if (!/\.(ts|tsx|js|mjs|cjs|json|md|css)$/.test(file)) return;
    if (file.includes(`${path.sep}node_modules${path.sep}`)) return;
    spawnSync(prettier, ["--write", "--log-level", "silent", file], { cwd: root, timeout: 15000 });
  } catch {
    // ignore: formatting is best-effort
  }
});
