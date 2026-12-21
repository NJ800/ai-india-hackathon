import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { trackOrder } from "@/server/services/orders";

/** Track one of the caller's orders (another user's id → 404 ORDER_NOT_FOUND). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const { id } = await ctx.params;
    return json(await trackOrder(db, me.id, { order_id: id }, serviceCtx()));
  });
}
