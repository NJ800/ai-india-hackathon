import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { previewOrder } from "@/server/services/orders";

/** Validate + price the cart and return a confirmation_id (valid 5 minutes). */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(await previewOrder(db, me.id, serviceCtx()), 201);
  });
}
