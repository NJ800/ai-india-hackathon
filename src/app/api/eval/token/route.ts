import type { NextRequest } from "next/server";
import { env } from "@/env";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { clientIp, handle, json, limiter, readJson } from "@/server/http";
import { createEvalUser } from "@/server/services/auth";

// Generous enough for a full grader run (40 intents + MCP tests) from one IP.
const checkRate = limiter({ limit: 120, windowMs: 60_000 });

/**
 * Frozen contract (project spec §1; documented in the README):
 * POST {"diet","allergens","city","budget"} → 200 {"token"}; 400 on bad input.
 * Creates a fresh user each call. No cookies, so no CSRF concern; any
 * Content-Type is accepted because graders may not set one.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    if (!env().EVAL_TOKEN_ENABLED) throw new AppError("NOT_FOUND", "Not found", 404);
    checkRate(`eval:${clientIp(req)}`);
    const body = await readJson(req);
    const { token } = await createEvalUser(await getDb(), body);
    return json({ token });
  });
}
