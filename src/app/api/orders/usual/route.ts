import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, requireUser } from "@/server/http";
import { usualOrder } from "@/server/services/usual";

/** "Your usual" for the logged-in user, derived from their recent orders, or null. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json({ usual: await usualOrder(db, me.id) });
  });
}
