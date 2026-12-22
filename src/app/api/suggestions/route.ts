import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { getSuggestions } from "@/server/services/suggest";
import { weatherSource } from "@/server/services/weather";

/** GET /api/suggestions: ideas for right now (IST time of day + weather), profile rules applied. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(await getSuggestions(db, me.id, serviceCtx(), weatherSource()));
  });
}
