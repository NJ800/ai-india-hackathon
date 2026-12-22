import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import {
  clientIp,
  handle,
  json,
  limiter,
  readJson,
  signupLimit,
  withSessionCookie,
} from "@/server/http";
import { env } from "@/env";
import { signup } from "@/server/services/auth";

let checkRate: ((key: string) => void) | undefined;

/** Built on first use, so env is read at request time (not during the build). */
function signupRate() {
  const e = env();
  checkRate ??= limiter({
    limit: signupLimit(e.NODE_ENV, e.SIGNUP_RATE_PER_MIN),
    windowMs: 60_000,
  });
  return checkRate;
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    signupRate()(`signup:${clientIp(req)}`);
    const user = await signup(await getDb(), await readJson(req, { requireJsonType: true }));
    return withSessionCookie(json({ user }, 201), user);
  });
}
