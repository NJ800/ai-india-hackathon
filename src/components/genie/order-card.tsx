"use client";

import Link from "next/link";
import { RollingNumber } from "../app/rolling-number";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rupees } from "../api";
import { ConfirmDialog } from "../app/bits";
import { StageIcon } from "../app/food-icons";
import { ORDER_STATUS_LABEL } from "../app/format";
import { orderHeadline, OrderTimeline, useNow, useOrder } from "../app/order-tracking";
import { Stamp } from "../app/stamp";
import { Ticket } from "../app/ticket";
import { isActiveOrder, minutesLeft, stageProgress } from "../app/ticket-model";

/**
 * The live order beside the chat, as its kitchen ticket: minutes left as the
 * biggest number, the real stage, a progress line that moves only when the
 * status does, and Cancel while the backend still allows it. The panel picks
 * an active order first (panel-order.ts).
 */
export function OrderCard({
  orderId,
  onChange,
}: {
  orderId: string | null;
  onChange?: () => void;
}) {
  const { order, cancel } = useOrder(orderId);
  const now = useNow(30_000);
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

  const active = isActiveOrder(order.status);
  const mins = minutesLeft(order, now);
  const variant = order.status === "CANCELLED" ? "cancelled" : active ? "live" : "past";

  return (
    <section aria-labelledby="order-h" data-testid="order-card">
      <h2 id="order-h" className="sr-only">
        Your order
      </h2>
      <Ticket
        as="div"
        variant={variant}
        title={order.restaurant.name}
        meta={`#${order.order_id.slice(0, 8)} · ${rupees(order.total_rupees)} · ${orderHeadline(order)} IST`}
        stamp={<Stamp status={order.status} data-testid="order-status" />}
        footer={
          <div className="space-y-3">
            <OrderTimeline order={order} compact />
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" className="h-11 rounded-[10px]">
                <Link href={`/orders/${order.order_id}`}>Details</Link>
              </Button>
              {order.can_cancel && (
                <Button
                  variant="destructive"
                  className="h-11 rounded-[10px]"
                  onClick={() => setConfirming(true)}
                >
                  Cancel order
                </Button>
              )}
            </div>
            {cancelError && <p className="text-xs text-destructive">{cancelError}</p>}
          </div>
        }
      >
        {active && mins !== null && (
          <li className="list-none">
            <div className="flex items-end justify-between gap-3">
              <p aria-live="polite">
                <span className="num font-heading text-5xl leading-none font-[750]">
                  <RollingNumber text={String(mins)} />
                </span>
                <span className="ml-1 font-heading text-lg font-[700]">min</span>
                <span className="sr-only"> left</span>
              </p>
              <p className="flex items-center gap-1.5 pb-1 text-sm font-medium">
                <StageIcon stage={order.status} className="size-5" />
                {ORDER_STATUS_LABEL[order.status] ?? order.status}
              </p>
            </div>
            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3"
              role="progressbar"
              aria-label="Order progress, by stage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(stageProgress(order.status) * 100)}
            >
              <div
                className="h-full rounded-full bg-success transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${stageProgress(order.status) * 100}%` }}
              />
            </div>
          </li>
        )}
        <li className="list-none text-xs text-muted-foreground">
          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
        </li>
      </Ticket>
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
