import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, requireUser } from "@/server/http";
import { orderEventStream } from "@/server/order-events";
import { serviceCtx } from "@/server/services/config";
import { trackOrder } from "@/server/services/orders";

/** The stream closes after ~50 s (ORDER_EVENT_DEFAULTS.maxMs), inside this limit. */
export const maxDuration = 60;

/**
 * Live tracking of one of the caller's orders as Server-Sent Events (G3).
 * The session and the order are checked before the stream opens, so errors are
 * the usual JSON: 401 without a session, 404 ORDER_NOT_FOUND for another user's order.
 * Events: `order` (the same body as GET /api/orders/:id), sent at once and on every
 * status change; `: ping` comments keep the connection open.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const { id } = await ctx.params;
    const load = async () => trackOrder(db, me.id, { order_id: id }, serviceCtx());

    const stream = orderEventStream(await load(), { load, signal: req.signal });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      },
    });
  });
}
