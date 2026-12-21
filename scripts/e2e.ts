/**
 * `pnpm test:e2e`: run the MCP SDK e2e suite over real HTTP.
 *
 * - With MCP_BASE_URL set (e.g. the Vercel URL): test that server as-is.
 * - Otherwise: build if needed, seed local PGlite, start `next start` on a free
 *   port with SIM_SPEED=100, run the suite against it, then stop the server.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const node = process.execPath;
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const vitestBin = path.join(root, "node_modules", "vitest", "vitest.mjs");
const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");

function run(args: string[], env: NodeJS.ProcessEnv = process.env): number {
  return spawnSync(node, args, { stdio: "inherit", env }).status ?? 1;
}

async function waitFor(url: string, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server did not start at ${url}`);
}

async function main(): Promise<number> {
  const remote = process.env.MCP_BASE_URL;
  let server: ChildProcess | undefined;
  let base = remote;
  if (!base) {
    if (!existsSync(path.join(root, ".next", "BUILD_ID"))) {
      if (run([nextBin, "build"]) !== 0) return 1;
    }
    if (run([tsxCli, "scripts/db-seed.ts"]) !== 0) return 1;
    const port = 3210 + Math.floor(Math.random() * 500);
    base = `http://localhost:${port}`;
    server = spawn(node, [nextBin, "start", "-p", String(port)], {
      stdio: ["ignore", "inherit", "inherit"],
      env: {
        ...process.env,
        DATABASE_URL: "",
        SIM_SPEED: "100",
        AUTH_SECRET: process.env.AUTH_SECRET || randomBytes(32).toString("hex"),
      },
    });
    await waitFor(`${base}/`, 60_000);
  }
  console.log(`\nMCP e2e against ${base}\n`);
  try {
    return run([vitestBin, "run", "src/server/mcp/mcp.e2e.test.ts"], {
      ...process.env,
      MCP_BASE_URL: base,
    });
  } finally {
    server?.kill();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
