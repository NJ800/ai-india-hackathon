import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { clientIp, handle, json, limiter, readJson, withSessionCookie } from "@/server/http";
import { signup } from "@/server/services/auth";

const checkRate = limiter({ limit: 10, windowMs: 60_000 });

export async function POST(req: NextRequest) {
  return handle(async () => {
    checkRate(`signup:${clientIp(req)}`);
    const user = await signup(await getDb(), await readJson(req, { requireJsonType: true }));
    return withSessionCookie(json({ user }, 201), user);
  });
}
