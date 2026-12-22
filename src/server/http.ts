import { NextResponse, type NextRequest } from "next/server";
import { env, EnvConfigError } from "../env";
import { SESSION_COOKIE, SESSION_TTL_S, signSession, verifySession } from "./auth/session";
import type { Db } from "./db/client";
import { AppError } from "./errors";
import { createRateLimiter } from "./rate-limit";
import { getUser, type PublicUser } from "./services/auth";

const MAX_BODY_BYTES = 16 * 1024;
const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/**
 * Run a route body. AppErrors become `{ code, message, details }` with their
 * status; anything else is a generic 500. Only the error name is logged:
 * never the request body, cookies or tokens.
 */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) {
      const headers: Record<string, string> = {};
      if (typeof e.details.retry_after_s === "number") {
        headers["Retry-After"] = String(e.details.retry_after_s);
      }
      return json(e.toJSON(), e.status, headers);
    }
    // Env errors name variables only (tested), so log them in full to make a
    // misconfigured deploy diagnosable. Other messages may embed query params.
    if (e instanceof EnvConfigError) console.error("[api]", e.message);
    else console.error("[api] unhandled error:", e instanceof Error ? e.name : typeof e);
    return json({ code: "INTERNAL_ERROR", message: "Internal error", details: {} }, 500);
  }
}

/**
 * Parse a JSON body (≤16 KB unless `maxBytes` says otherwise). `requireJsonType`
 * blocks cross-site form posts on cookie-authenticated routes (a form can't
 * send application/json without CORS).
 */
export async function readJson(
  req: NextRequest,
  {
    requireJsonType = false,
    maxBytes = MAX_BODY_BYTES,
  }: { requireJsonType?: boolean; maxBytes?: number } = {},
): Promise<unknown> {
  const mediaType = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (requireJsonType && mediaType !== "application/json") {
    throw new AppError("UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json", 415);
  }
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large", 413);
  }
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large", 413);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError("INVALID_JSON", "Request body must be valid JSON", 400);
  }
}

/**
 * Turn URL search params into a typed object for zod: listed numeric keys are
 * converted with Number(), booleans from "true"/"false", lists split on commas.
 * Unknown keys pass through as strings (zod ignores them).
 */
export function queryParams(
  req: NextRequest,
  spec: { numbers?: string[]; booleans?: string[]; lists?: string[] } = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of req.nextUrl.searchParams) {
    if (v === "") continue;
    if (spec.numbers?.includes(k)) out[k] = Number(v);
    else if (spec.booleans?.includes(k)) out[k] = v === "true" ? true : v === "false" ? false : v;
    else if (spec.lists?.includes(k)) out[k] = v.split(",").map((s) => s.trim());
    else out[k] = v;
  }
  return out;
}

/** Client IP. On Vercel the platform sets x-forwarded-for (client-supplied values are overwritten). */
export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

/** Sign-ups per IP per minute: configurable for local test servers, never above 10 in production. */
export function signupLimit(nodeEnv: string, configured: number): number {
  const PROD_MAX = 10;
  return nodeEnv === "production" ? Math.min(configured, PROD_MAX) : configured;
}

export function limiter(opts: { limit: number; windowMs: number }) {
  const rl = createRateLimiter(opts);
  return (key: string) => {
    const r = rl.hit(key);
    if (!r.ok) {
      throw new AppError("RATE_LIMITED", "Too many requests, try again later", 429, {
        retry_after_s: r.retryAfterS,
      });
    }
  };
}

/**
 * The logged-in user (session cookie), or null. The user is re-read from the DB,
 * so a deleted user, or a cookie issued before logout (stale session version), is rejected.
 */
export async function sessionUser(req: NextRequest, db: Db): Promise<PublicUser | null> {
  return userFromSessionCookie(db, req.cookies.get(SESSION_COOKIE)?.value);
}

/** Same check from a raw cookie value (used by server components via next/headers). */
export async function userFromSessionCookie(
  db: Db,
  cookie: string | undefined,
): Promise<PublicUser | null> {
  const s = await verifySession(cookie);
  const user = s ? await getUser(db, s.userId) : null;
  return user && user.sessionVersion === s?.sessionVersion ? user : null;
}

export async function requireUser(req: NextRequest, db: Db): Promise<PublicUser> {
  const user = await sessionUser(req, db);
  if (!user) throw new AppError("UNAUTHENTICATED", "Login required", 401);
  return user;
}

export async function withSessionCookie(res: NextResponse, user: PublicUser) {
  res.cookies.set(SESSION_COOKIE, await signSession(user.id, user.sessionVersion), {
    httpOnly: true,
    secure: env().NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_S,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
