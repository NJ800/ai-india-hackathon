import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, limiter, requireUser } from "@/server/http";
import { issueMcpToken, revokeMcpTokens } from "@/server/services/tokens";

const checkRate = limiter({ limit: 10, windowMs: 60_000 });

/**
 * Issue an MCP bearer token for the logged-in user (for Claude Desktop, Cursor,
 * Inspector, and Genie's own MCP client). The plaintext is shown once.
 * Cross-site POSTs don't carry the SameSite=Lax cookie, so this can't be triggered by another site.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    checkRate(`tokens:${me.id}`);
    const { token, expiresAt } = await issueMcpToken(db, me.id);
    return json({ token, expires_at: expiresAt.toISOString() }, 201);
  });
}

/** Revoke all of the logged-in user's MCP tokens (use after a token leaks). */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json({ revoked: await revokeMcpTokens(db, me.id) });
  });
}
