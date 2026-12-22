import { randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { env } from "../../env";

export const SESSION_COOKIE = "twiggy_session";
export const SESSION_TTL_S = 7 * 24 * 60 * 60;

const ISSUER = "twiggy";
const AUDIENCE = "twiggy-web";

// Production requires AUTH_SECRET (enforced in env.ts). In dev/test without one,
// use a random per-process key: sessions reset on restart, but there is no
// well-known fallback secret that could be used to forge cookies.
const globalForKey = globalThis as unknown as { __twiggyDevSessionKey?: Uint8Array };

/** The server signing key (sessions, group share links). */
export function signingKey(): Uint8Array {
  const secret = env().AUTH_SECRET;
  if (secret) return new TextEncoder().encode(secret);
  globalForKey.__twiggyDevSessionKey ??= randomBytes(32);
  return globalForKey.__twiggyDevSessionKey;
}

/**
 * Signed HS256 session JWT: the user id plus the user's current session
 * version (`sv`). requireUser rejects a cookie whose `sv` no longer matches.
 */
export async function signSession(
  userId: string,
  sessionVersion: number,
  now: Date = new Date(),
): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(iat + SESSION_TTL_S)
    .sign(signingKey());
}

const claims = z.object({ sub: z.uuid(), sv: z.number().int().nonnegative() });

/** User id + session version from a valid session JWT, or null (bad signature, expired, malformed). */
export async function verifySession(
  jwt: string | undefined,
  now: Date = new Date(),
): Promise<{ userId: string; sessionVersion: number } | null> {
  if (!jwt) return null;
  try {
    const { payload } = await jwtVerify(jwt, signingKey(), {
      algorithms: ["HS256"],
      issuer: ISSUER,
      audience: AUDIENCE,
      currentDate: now,
    });
    const c = claims.safeParse(payload);
    return c.success ? { userId: c.data.sub, sessionVersion: c.data.sv } : null;
  } catch {
    return null;
  }
}
