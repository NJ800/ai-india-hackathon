import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, readJson, requireUser } from "@/server/http";
import { updateProfile } from "@/server/services/auth";

/** The logged-in user's own profile. There is no user id parameter: it always comes from the session. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req, await getDb());
    return json({ user });
  });
}

/** Replace the logged-in user's profile (diet, allergens, city, budget, lat/lng). */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const user = await updateProfile(db, me.id, await readJson(req, { requireJsonType: true }));
    return json({ user });
  });
}
