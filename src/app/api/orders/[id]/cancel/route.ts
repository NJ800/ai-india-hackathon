import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { cancelOrder } from "@/server/services/orders";

/** Cancel while PLACED/ACCEPTED; otherwise 409 CANNOT_CANCEL. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const { id } = await ctx.params;
    return json(await cancelOrder(db, me.id, { order_id: id }, serviceCtx()));
  });
}
