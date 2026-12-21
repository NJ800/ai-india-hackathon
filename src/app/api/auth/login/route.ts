import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { clientIp, handle, json, limiter, readJson, withSessionCookie } from "@/server/http";
import { login } from "@/server/services/auth";

const checkIpRate = limiter({ limit: 20, windowMs: 60_000 });
// Per-account brake too, so rotating IPs can't credential-stuff one email.
const checkEmailRate = limiter({ limit: 10, windowMs: 60_000 });

export async function POST(req: NextRequest) {
  return handle(async () => {
    checkIpRate(`login:${clientIp(req)}`);
    const body = await readJson(req, { requireJsonType: true });
    const email = (body as { email?: unknown } | null)?.email;
    if (typeof email === "string") checkEmailRate(`login-email:${email.trim().toLowerCase()}`);
    const user = await login(await getDb(), body);
    return withSessionCookie(json({ user }), user);
  });
}
