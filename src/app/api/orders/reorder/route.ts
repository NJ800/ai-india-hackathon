import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, readJson, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { reorder } from "@/server/services/reorder";

/**
 * POST { order_id } | { usual: true }, optional replace_cart: re-checks every item
 * and fills the cart. Never places an order (checkout does preview + confirm).
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(
      await reorder(db, me.id, await readJson(req, { requireJsonType: true }), serviceCtx()),
    );
  });
}
