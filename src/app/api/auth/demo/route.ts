import type { NextRequest } from "next/server";
import { DEMO_ACCOUNT } from "@/lib/demo-account";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { clientIp, handle, json, limiter, readJson, withSessionCookie } from "@/server/http";
import { login } from "@/server/services/auth";

const checkIpRate = limiter({ limit: 20, windowMs: 60_000 });

/**
 * "Try the demo": signs in as the public demo account shown on /login, through
 * the same login service as the form. It never creates or changes an account;
 * where the demo account wasn't set up (`pnpm demo:account`), it says so.
 * JSON-only like every auth route (the 415 CSRF guard).
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    checkIpRate(`demo:${clientIp(req)}`);
    await readJson(req, { requireJsonType: true });
    try {
      const user = await login(await getDb(), {
        email: DEMO_ACCOUNT.email,
        password: DEMO_ACCOUNT.password,
      });
      return withSessionCookie(json({ user }), user);
    } catch (e) {
      if (e instanceof AppError && e.code === "INVALID_CREDENTIALS") {
        throw new AppError(
          "DEMO_UNAVAILABLE",
          "The demo account isn't set up on this server.",
          404,
        );
      }
      throw e;
    }
  });
}
