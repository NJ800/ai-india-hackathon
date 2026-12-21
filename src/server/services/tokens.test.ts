import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { mcpTokens } from "@/server/db/schema";
import { insertUser, testDb } from "@/test/db";
import { issueMcpToken, MCP_TOKEN_TTL_MS, resolveMcpToken, deleteMcpToken } from "./tokens";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

describe("MCP tokens", () => {
  it("issues a 32-byte random token that resolves to its own user", async () => {
    const a = await insertUser(db);
    const b = await insertUser(db);
    const ta = await issueMcpToken(db, a.id);
    const tb = await issueMcpToken(db, b.id);
    expect(ta.token).toMatch(/^twg_[A-Za-z0-9_-]{43}$/);
    expect(ta.token).not.toBe(tb.token);
    expect(await resolveMcpToken(db, ta.token)).toBe(a.id);
    expect(await resolveMcpToken(db, tb.token)).toBe(b.id);
  });

  it("stores only the SHA-256 hash, never the token", async () => {
    const u = await insertUser(db);
    const { token } = await issueMcpToken(db, u.id);
    const rows = await db.select().from(mcpTokens).where(eq(mcpTokens.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("expires at the TTL boundary (valid just before, invalid at expiry)", async () => {
    const u = await insertUser(db);
    const now = new Date("2026-12-22T00:00:00Z");
    const { token, expiresAt } = await issueMcpToken(db, u.id, { now });
    expect(expiresAt.getTime()).toBe(now.getTime() + MCP_TOKEN_TTL_MS);
    expect(await resolveMcpToken(db, token, new Date(expiresAt.getTime() - 1))).toBe(u.id);
    expect(await resolveMcpToken(db, token, expiresAt)).toBeNull();
  });

  it("rejects revoked tokens", async () => {
    const u = await insertUser(db);
    const { token } = await issueMcpToken(db, u.id);
    await db.update(mcpTokens).set({ revokedAt: new Date() }).where(eq(mcpTokens.userId, u.id));
    expect(await resolveMcpToken(db, token)).toBeNull();
  });

  it.each([
    "",
    "twg_",
    "Bearer x",
    "twg_" + "a".repeat(43), // well-formed but never issued
    "twg_" + "a".repeat(5000),
    "' OR 1=1 --",
  ])("rejects %j", async (bad) => {
    expect(await resolveMcpToken(db, bad)).toBeNull();
  });

  it("a token stops working when its user is deleted (cascade)", async () => {
    const { users } = await import("@/server/db/schema");
    const u = await insertUser(db);
    const { token } = await issueMcpToken(db, u.id);
    await db.delete(users).where(eq(users.id, u.id));
    expect(await resolveMcpToken(db, token)).toBeNull();
  });

  it("deleteMcpToken deletes only that token, once", async () => {
    const u = await insertUser(db);
    const a = await issueMcpToken(db, u.id);
    const b = await issueMcpToken(db, u.id);
    expect(await deleteMcpToken(db, a.token)).toBe(true);
    expect(await deleteMcpToken(db, a.token)).toBe(false);
    expect(await resolveMcpToken(db, a.token)).toBeNull();
    expect(await resolveMcpToken(db, b.token)).toBe(u.id);
  });
});
