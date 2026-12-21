import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { testDb } from "@/test/db";
import { createEvalUser, login, signup, updateProfile } from "./auth";
import { resolveMcpToken } from "./tokens";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

const profile = { diet: "veg", city: "Pune" } as const;

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
  throw new Error("expected an AppError");
}

describe("signup", () => {
  it("creates a user with a lower-cased email and a hashed password", async () => {
    const u = await signup(db, {
      email: "Asha@Example.com",
      password: "correct horse",
      ...profile,
      allergens: ["groundnut"],
    });
    expect(u.email).toBe("asha@example.com");
    expect(u.allergens).toEqual(["peanut"]);
    expect(u.budgetPaise).toBe(50_000);
    const [row] = await db.select().from(users).where(eq(users.id, u.id));
    expect(row!.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row!.passwordHash).not.toContain("correct horse");
    expect(u).not.toHaveProperty("passwordHash");
  });

  it("rejects a duplicate email regardless of case", async () => {
    await signup(db, { email: "dup@example.com", password: "password1", ...profile });
    expect(
      await codeOf(signup(db, { email: "DUP@example.com", password: "password1", ...profile })),
    ).toBe("EMAIL_TAKEN");
  });

  it.each([
    ["short password", { email: "a@b.co", password: "1234567", ...profile }],
    ["password over 72 bytes", { email: "a@b.co", password: "é".repeat(37), ...profile }],
    ["bad email", { email: "not-an-email", password: "password1", ...profile }],
    ["missing diet", { email: "a@b.co", password: "password1", city: "Pune" }],
  ])("rejects %s with VALIDATION_ERROR", async (_n, body) => {
    expect(await codeOf(signup(db, body))).toBe("VALIDATION_ERROR");
  });
});

describe("login", () => {
  it("returns the user for the right password, case-insensitive email", async () => {
    const u = await signup(db, { email: "login@example.com", password: "s3cret-pass", ...profile });
    const got = await login(db, { email: "LOGIN@example.com", password: "s3cret-pass" });
    expect(got.id).toBe(u.id);
  });

  it("uses one error code for wrong password and unknown email", async () => {
    await signup(db, { email: "wp@example.com", password: "s3cret-pass", ...profile });
    expect(await codeOf(login(db, { email: "wp@example.com", password: "nope-nope" }))).toBe(
      "INVALID_CREDENTIALS",
    );
    expect(await codeOf(login(db, { email: "ghost@example.com", password: "nope-nope" }))).toBe(
      "INVALID_CREDENTIALS",
    );
  });
});

describe("createEvalUser", () => {
  it("creates a fresh user per call with a working MCP token", async () => {
    const a = await createEvalUser(db, { diet: "jain", allergens: ["peanut"], city: "Delhi" });
    const b = await createEvalUser(db, { diet: "jain", allergens: ["peanut"], city: "Delhi" });
    expect(a.userId).not.toBe(b.userId);
    expect(await resolveMcpToken(db, a.token)).toBe(a.userId);
    const [row] = await db.select().from(users).where(eq(users.id, a.userId));
    expect(row).toMatchObject({
      diet: "jain",
      allergens: ["peanut"],
      city: "Delhi",
      budgetPaise: 50_000,
      isEval: true,
      email: null,
      passwordHash: null,
    });
  });
});

describe("updateProfile", () => {
  it("only changes the given user's row", async () => {
    const a = await signup(db, { email: "pa@example.com", password: "password1", ...profile });
    const b = await signup(db, { email: "pb@example.com", password: "password1", ...profile });
    const updated = await updateProfile(db, a.id, {
      diet: "nonveg",
      city: "Mumbai",
      allergens: ["egg"],
      budget: 800,
    });
    expect(updated).toMatchObject({ diet: "nonveg", city: "Mumbai", budgetPaise: 80_000 });
    const [rowB] = await db.select().from(users).where(eq(users.id, b.id));
    expect(rowB).toMatchObject({ diet: "veg", city: "Pune", allergens: [] });
  });

  it("rejects an invalid profile", async () => {
    const a = await signup(db, { email: "pc@example.com", password: "password1", ...profile });
    expect(await codeOf(updateProfile(db, a.id, { diet: "vegan", city: "Pune" }))).toBe(
      "VALIDATION_ERROR",
    );
  });
});
