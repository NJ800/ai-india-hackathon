import { compare, hash } from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { users, type User } from "../db/schema";
import { AppError } from "../errors";
import { profileFields, profileInputSchema } from "./profile";
import { issueMcpToken } from "./tokens";

const BCRYPT_COST = 10;
// A real bcrypt hash (same cost), compared against when the email is unknown so
// both failure paths take about the same time (no account enumeration by timing).
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hash("not-a-real-password", BCRYPT_COST));

/** Public user shape: never includes the password hash. */
export type PublicUser = Omit<User, "passwordHash">;

export function toPublicUser(u: User): PublicUser {
  const rest: Partial<User> = { ...u };
  delete rest.passwordHash;
  return rest as PublicUser;
}

const email = z
  .email()
  .max(254)
  .transform((e) => e.toLowerCase());
// bcrypt only uses the first 72 bytes; reject longer input instead of silently truncating.
const password = z
  .string()
  .min(8)
  .refine((p) => Buffer.byteLength(p, "utf8") <= 72, "Password must be at most 72 bytes");

const signupSchema = z.object({ email, password, ...profileFields });
const loginSchema = z.object({ email, password: z.string().max(200) });

export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid input", 400, {
      issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return r.data;
}

function isUniqueViolation(e: unknown): boolean {
  // Postgres 23505, possibly wrapped by Drizzle in `cause`.
  for (let cur = e; cur && typeof cur === "object"; cur = (cur as { cause?: unknown }).cause) {
    if ((cur as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

export async function signup(db: Db, input: unknown): Promise<PublicUser> {
  const { email: mail, password: pw, ...rest } = parseOrThrow(signupSchema, input);
  const profile = parseOrThrow(profileInputSchema, rest);
  const passwordHash = await hash(pw, BCRYPT_COST);
  try {
    const [u] = await db
      .insert(users)
      .values({ email: mail, passwordHash, ...profile })
      .returning();
    return toPublicUser(u!);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("EMAIL_TAKEN", "Email already registered", 409);
    throw e;
  }
}

export async function login(db: Db, input: unknown): Promise<PublicUser> {
  const { email: mail, password: pw } = parseOrThrow(loginSchema, input);
  const [u] = await db.select().from(users).where(eq(users.email, mail)).limit(1);
  const ok = await compare(pw, u?.passwordHash ?? (await getDummyHash()));
  if (!u?.passwordHash || !ok) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password", 401);
  }
  return toPublicUser(u);
}

export async function getUser(db: Db, userId: string): Promise<PublicUser | null> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return u ? toPublicUser(u) : null;
}

/** Invalidate every session cookie of this user (logout everywhere). */
export async function endSessions(db: Db, userId: string): Promise<void> {
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId));
}

/** Replace the caller's profile. Scoped to `userId`; can't touch other users. */
export async function updateProfile(db: Db, userId: string, input: unknown): Promise<PublicUser> {
  const profile = parseOrThrow(profileInputSchema, input);
  const [u] = await db.update(users).set(profile).where(eq(users.id, userId)).returning();
  if (!u) throw new AppError("NOT_FOUND", "User not found", 404);
  return toPublicUser(u);
}

/** POST /api/eval/token: a fresh password-less user with the given profile, plus an MCP token. */
export async function createEvalUser(
  db: Db,
  input: unknown,
): Promise<{ userId: string; token: string; expiresAt: Date }> {
  const profile = parseOrThrow(profileInputSchema, input);
  const [u] = await db
    .insert(users)
    .values({ ...profile, isEval: true })
    .returning({ id: users.id });
  const { token, expiresAt } = await issueMcpToken(db, u!.id);
  return { userId: u!.id, token, expiresAt };
}
