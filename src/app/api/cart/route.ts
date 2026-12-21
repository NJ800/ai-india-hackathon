import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, readJson, requireUser } from "@/server/http";
import { addToCart, clearCart, updateCartItem, viewCart } from "@/server/services/cart";
import { serviceCtx } from "@/server/services/config";

/** The caller's cart. There is no user id parameter: it always comes from the session. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(await viewCart(db, me.id, serviceCtx()));
  });
}

/** Add a dish: { dish_id, quantity?, replace_cart? }. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const body = await readJson(req, { requireJsonType: true });
    return json(await addToCart(db, me.id, body, serviceCtx()));
  });
}

/** Set a quantity: { dish_id, quantity } (0 removes). */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const body = await readJson(req, { requireJsonType: true });
    return json(await updateCartItem(db, me.id, body, serviceCtx()));
  });
}

/** Empty the cart. */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    return json(await clearCart(db, me.id, serviceCtx()));
  });
}
