"use client";

import { useEffect, useState } from "react";
import { api, rupees, type OrderView } from "../api";

const POLL_MS = 3000;
const FINAL = new Set(["DELIVERED", "CANCELLED"]);
const LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

/**
 * Order tracking (G3). Polls GET /api/orders/:id every 3 s until the order is
 * delivered or cancelled. Status is computed on the server from the stored
 * schedule, so polling is all it takes: no worker, no long-lived stream.
 * With no `orderId` yet, it shows the user's latest order, if any.
 */
export function OrderCard({
  orderId,
  onChange,
}: {
  orderId: string | null;
  onChange?: () => void;
}) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void api<OrderView>(
      orderId ? `/api/orders/${encodeURIComponent(orderId)}` : "/api/orders",
    ).then((r) => {
      if (live) setOrder(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [orderId, tick]);

  const status = order?.status;
  useEffect(() => {
    if (!status || FINAL.has(status)) return;
    const t = setTimeout(() => setTick((n) => n + 1), POLL_MS);
    return () => clearTimeout(t);
  }, [status, tick]);

  if (!order) return null;

  async function cancel() {
    setCancelError(null);
    const r = await api<OrderView>(`/api/orders/${encodeURIComponent(order!.order_id)}/cancel`, {
      method: "POST",
      body: {},
    });
    if (r.ok) setOrder(r.data);
    else setCancelError(r.error.message);
    onChange?.();
  }

  return (
    <section
      aria-labelledby="order-h"
      aria-live="polite"
      className="rounded-lg border border-neutral-200 p-4"
      data-testid="order-card"
    >
      <h2 id="order-h" className="flex items-center justify-between font-semibold">
        <span>Your order</span>
        <span
          data-testid="order-status"
          className={`rounded-full px-2 py-0.5 text-xs ${order.status === "CANCELLED" ? "bg-neutral-200" : "bg-green-100 text-green-800"}`}
        >
          {LABEL[order.status] ?? order.status}
        </span>
      </h2>
      <p className="mt-1 text-sm text-neutral-600">
        {order.restaurant.name} · {rupees(order.total_rupees)}
      </p>
      <p className="text-xs text-neutral-600">
        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
      </p>
      <p className="text-xs text-neutral-500">
        #{order.order_id.slice(0, 8)} · ETA{" "}
        {new Date(order.expected_delivery_at).toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        })}{" "}
        IST
      </p>
      <ol className="mt-3 space-y-1 text-xs">
        {order.timeline.map((s) => (
          <li key={s.status} className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${s.reached ? "bg-green-600" : "bg-neutral-300"}`}
              aria-hidden
            />
            <span className={s.reached ? "" : "text-neutral-400"}>
              {LABEL[s.status] ?? s.status}
            </span>
          </li>
        ))}
      </ol>
      {order.can_cancel && (
        <button
          type="button"
          onClick={cancel}
          className="mt-3 rounded-md border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-50"
        >
          Cancel order
        </button>
      )}
      {cancelError && <p className="mt-2 text-xs text-red-700">{cancelError}</p>}
    </section>
  );
}
