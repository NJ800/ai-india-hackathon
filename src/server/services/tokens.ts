import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { mcpTokens } from "../db/schema";

/** MCP bearer tokens live 30 days (graders may reuse a token across a long run). */
export const MCP_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const PREFIX = "twg_";
/** "twg_" + base64url(32 bytes) = 4 + 43 chars. Anything else is rejected before touching the DB. */
const TOKEN_FORMAT = /^twg_[A-Za-z0-9_-]{43}$/;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Issue a new MCP token. The plaintext is returned once and never stored:
 * only its SHA-256 goes in the DB, so a DB leak doesn't leak usable tokens.
 */
export async function issueMcpToken(
  db: Db,
  userId: string,
  { now = new Date(), ttlMs = MCP_TOKEN_TTL_MS }: { now?: Date; ttlMs?: number } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = PREFIX + randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + ttlMs);
  await db.insert(mcpTokens).values({ userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

/** Revoke all of a user's active MCP tokens (e.g. after a leak). Returns how many were revoked. */
export async function revokeMcpTokens(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const rows = await db
    .update(mcpTokens)
    .set({ revokedAt: now })
    .where(and(eq(mcpTokens.userId, userId), isNull(mcpTokens.revokedAt)))
    .returning({ id: mcpTokens.id });
  return rows.length;
}

/**
 * Delete one token by its plaintext value. Used for Genie's per-turn token:
 * it is never needed again, so it doesn't stay behind as a revoked row.
 */
export async function deleteMcpToken(db: Db, token: string): Promise<boolean> {
  const rows = await db
    .delete(mcpTokens)
    .where(eq(mcpTokens.tokenHash, hashToken(token)))
    .returning({ id: mcpTokens.id });
  return rows.length > 0;
}

/** The user id for a valid, unexpired, unrevoked token; otherwise null. */
export async function resolveMcpToken(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (!TOKEN_FORMAT.test(token)) return null;
  const [row] = await db
    .select({ userId: mcpTokens.userId })
    .from(mcpTokens)
    .where(
      and(
        eq(mcpTokens.tokenHash, hashToken(token)),
        isNull(mcpTokens.revokedAt),
        gt(mcpTokens.expiresAt, now),
      ),
    )
    .limit(1);
  return row?.userId ?? null;
}
