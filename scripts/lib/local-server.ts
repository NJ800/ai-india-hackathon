/**
 * Start the production build locally for an end-to-end run (pnpm test:e2e,
 * pnpm eval): build if needed, seed local PGlite, `next start` on a free port.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

const root = process.cwd();
export const node = process.execPath;
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");

export function run(args: string[], env: NodeJS.ProcessEnv = process.env): number {
  return spawnSync(node, args, { stdio: "inherit", env }).status ?? 1;
}

/** A port the OS says is free right now (listen on 0, read it, close). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() =>
        typeof addr === "object" && addr ? resolve(addr.port) : reject(new Error("no port")),
      );
    });
  });
}

async function waitFor(url: string, ms: number, exited: () => boolean) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Our child died (e.g. EADDRINUSE): never fall through to some other server on that port.
    if (exited()) throw new Error(`Server process exited before it was ready at ${url}`);
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server did not start at ${url}`);
}

export interface LocalServer {
  base: string;
  stop: () => void;
}

/** Returns null if the build or seed failed (their output is already on screen). */
export async function startLocalServer(
  env: Record<string, string> = {},
  { quiet = false }: { quiet?: boolean } = {},
): Promise<LocalServer | null> {
  if (!existsSync(path.join(root, ".next", "BUILD_ID"))) {
    if (run([nextBin, "build"]) !== 0) return null;
  }
  // Seed the same database the server will use (local PGlite), even if .env sets DATABASE_URL.
  if (run([tsxCli, "scripts/db-seed.ts"], { ...process.env, DATABASE_URL: "" }) !== 0) return null;
  const port = await freePort();
  const base = `http://localhost:${port}`;
  const server: ChildProcess = spawn(node, [nextBin, "start", "-p", String(port)], {
    stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"],
    env: {
      ...process.env,
      DATABASE_URL: "",
      AUTH_SECRET: process.env.AUTH_SECRET || randomBytes(32).toString("hex"),
      // MCP e2e and evals never pay online; set (not unset) so .env's keys aren't loaded.
      RAZORPAY_KEY_ID: "",
      RAZORPAY_KEY_SECRET: "",
      RAZORPAY_WEBHOOK_SECRET: "",
      ...env,
    },
  });
  let exited = false;
  server.once("exit", () => (exited = true));
  try {
    await waitFor(`${base}/login`, 60_000, () => exited);
  } catch (err) {
    server.kill(); // don't leave a server holding the .pglite lock
    throw err;
  }
  return { base, stop: () => server.kill() };
}
