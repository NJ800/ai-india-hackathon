"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rupees } from "../api";
import { ConfirmDialog, StatusBadge } from "../app/bits";
import { istTime } from "../app/format";
import { OrderTimeline, useOrder } from "../app/order-tracking";

/** Tracking card beside the chat: the order Genie last touched, or the latest one. */
export function OrderCard({
  orderId,
  onChange,
}: {
  orderId: string | null;
  onChange?: () => void;
}) {
  const { order, cancel } = useOrder(orderId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  if (!order) return null;

  async function doCancel() {
    setBusy(true);
    setCancelError(await cancel());
    setBusy(false);
    setConfirming(false);
    onChange?.();
  }

  return (
    <section
      aria-labelledby="order-h"
      aria-live="polite"
      className="rounded-xl border bg-card p-4"
      data-testid="order-card"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="order-h" className="text-lg font-medium">
          Your order
        </h2>
        <StatusBadge status={order.status} data-testid="order-status" />
      </div>
      <p className="mt-1 text-sm">
        {order.restaurant.name} · <span className="num">{rupees(order.total_rupees)}</span>
      </p>
      <p className="text-xs text-muted-foreground">
        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
      </p>
      <p className="num mt-0.5 text-xs text-muted-foreground">
        #{order.order_id.slice(0, 8)} · arrives ~{istTime(order.expected_delivery_at)} IST
      </p>
      <div className="mt-3">
        <OrderTimeline order={order} compact />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`/orders/${order.order_id}`}>Details</Link>
        </Button>
        {order.can_cancel && (
          <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
            Cancel order
          </Button>
        )}
      </div>
      {cancelError && <p className="mt-2 text-xs text-destructive">{cancelError}</p>}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Cancel this order?"
        description={`${order.restaurant.name}, ${rupees(order.total_rupees)}. Orders can be cancelled until the kitchen starts preparing.`}
        confirmLabel="Cancel order"
        destructive
        busy={busy}
        onConfirm={doCancel}
      />
    </section>
  );
}
