import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, queryParams, requireUser } from "@/server/http";
import { getMenu } from "@/server/services/catalog";
import { serviceCtx } from "@/server/services/config";

/** GET /api/restaurants/R001/menu: every dish with allowed + blocked_reasons for the caller. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const { id } = await ctx.params;
    const filters = queryParams(req, {
      numbers: ["max_price", "spice_min", "spice_max"],
      lists: ["extra_allergens_to_avoid"],
    });
    return json(await getMenu(db, me.id, { ...filters, restaurant_id: id }, serviceCtx()));
  });
}
