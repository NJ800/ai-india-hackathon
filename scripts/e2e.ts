/**
 * `pnpm test:e2e`: run the MCP SDK e2e suite over real HTTP.
 *
 * - With MCP_BASE_URL set (e.g. the Vercel URL): test that server as-is.
 * - Otherwise: build if needed, seed local PGlite, start `next start` on a free
 *   port with SIM_SPEED=100, run the suite against it, then stop the server.
 */
import path from "node:path";
import { run, startLocalServer, type LocalServer } from "./lib/local-server";

const vitestBin = path.join(process.cwd(), "node_modules", "vitest", "vitest.mjs");

async function main(): Promise<number> {
  let server: LocalServer | null = null;
  let base = process.env.MCP_BASE_URL;
  if (!base) {
    server = await startLocalServer({ SIM_SPEED: "100" });
    if (!server) return 1;
    base = server.base;
  }
  console.log(`\nMCP e2e against ${base}\n`);
  try {
    return run([vitestBin, "run", "src/server/mcp/mcp.e2e.test.ts"], {
      ...process.env,
      MCP_BASE_URL: base,
    });
  } finally {
    server?.stop();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
