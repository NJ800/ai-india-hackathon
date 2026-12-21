import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, queryParams, requireUser } from "@/server/http";
import { searchRestaurants } from "@/server/services/catalog";
import { serviceCtx } from "@/server/services/config";

/** GET /api/restaurants?query=&city=&cuisine=&dish_query=&max_price=&max_eta_min=&... (profile filters always apply). */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const input = queryParams(req, {
      numbers: ["max_price", "min_rating", "max_eta_min", "spice_min", "spice_max", "limit"],
      booleans: ["open_now"],
      lists: ["extra_allergens_to_avoid"],
    });
    return json(await searchRestaurants(db, me.id, input, serviceCtx()));
  });
}
