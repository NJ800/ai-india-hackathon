import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { clearSessionCookie, handle, json, sessionUser } from "@/server/http";
import { endSessions } from "@/server/services/auth";

/**
 * Clears the cookie and bumps the user's session version, so a copy of the
 * old cookie (e.g. stolen) stops working too. Always 200, even without a session.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await sessionUser(req, db);
    if (me) await endSessions(db, me.id);
    return clearSessionCookie(json({ ok: true }));
  });
}
