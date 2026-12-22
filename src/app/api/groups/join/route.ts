import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { withGuestCookie } from "@/server/group-http";
import { clientIp, handle, json, limiter, readJson } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { joinGroup } from "@/server/services/groups";

// Joins per IP: enough for a table of friends, not for guessing or spamming links.
const checkRate = limiter({ limit: 20, windowMs: 60_000 });

/** POST { token, name, diet, allergens }: join as a guest; sets the group cookie. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    checkRate(`group-join:${clientIp(req)}`);
    const db = await getDb();
    const input = await readJson(req, { requireJsonType: true });
    const j = await joinGroup(db, input, serviceCtx());
    return withGuestCookie(json({ group_id: j.group_id }, 201), j.group_id, j.guest);
  });
}
