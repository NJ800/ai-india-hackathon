import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, readJson, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { placeOrder, trackOrder } from "@/server/services/orders";

/** The caller's latest order with its timeline. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(await trackOrder(db, me.id, {}, serviceCtx()));
  });
}

/** Place: { confirmation_id, acknowledgements? }. Idempotent per confirmation_id. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const body = await readJson(req, { requireJsonType: true });
    return json(await placeOrder(db, me.id, body, serviceCtx()), 201);
  });
}
