import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, queryParams, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { listOrders } from "@/server/services/orders";

/** GET /api/orders/history?limit= : the caller's recent orders, newest first (read-only). */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const input = queryParams(req, { numbers: ["limit"] });
    return json(await listOrders(db, me.id, input, serviceCtx()));
  });
}
