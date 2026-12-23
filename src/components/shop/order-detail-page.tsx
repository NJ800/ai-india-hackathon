"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, ErrorState, ListSkeleton, StatusBadge } from "../app/bits";
import { istDateTime, rupees } from "../app/format";
import { ReorderButton } from "./reorder";
import { orderHeadline, OrderTimeline, useOrder } from "../app/order-tracking";
import { PAYMENT_STATUS_LABEL } from "../app/payments";
import { RouteMap } from "../app/route-map";

const ACK_DONE: Record<string, string> = {
  over_budget: "You confirmed this order was over your budget.",
  high_value: "You confirmed this order was over ₹2,000.",
};

export function OrderDetailPage({ orderId }: { orderId: string }) {
  const { order, error, loaded, cancel } = useOrder(orderId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function doCancel() {
    setBusy(true);
    const err = await cancel();
    setBusy(false);
    setConfirming(false);
    if (err) toast.error(err);
    else toast.success("Order cancelled");
  }

  const back = (
    <Link
      href="/orders"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden /> All orders
    </Link>
  );

  if (!loaded)
    return (
      <div className="space-y-4">
        {back}
        <ListSkeleton rows={3} />
      </div>
    );
  if (!order) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorState
          message={
            error?.status === 404
              ? "No such order."
              : (error?.message ?? "Couldn't load this order.")
          }
        />
      </div>
    );
  }

  const live = order.status !== "DELIVERED" && order.status !== "CANCELLED";

  return (
    <div>
      {back}
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3 border-b pb-5">
        <div>
          <h1 className="text-section">{order.restaurant.name}</h1>
          <p className="num mt-1 text-sm text-muted-foreground">
            #{order.order_id.slice(0, 8)} · placed {istDateTime(order.placed_at)} IST
          </p>
        </div>
        <StatusBadge status={order.status} data-testid="order-status" />
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section
          aria-labelledby="progress-h"
          className="rounded-[20px] border bg-card p-5"
          aria-live="polite"
        >
          <RouteMap order={order} />
          <h2 id="progress-h" className="mt-5 text-xl font-semibold">
            {orderHeadline(order)} IST
          </h2>
          {live && (
            <p className="mt-1 text-sm text-muted-foreground">
              This page updates on its own every few seconds.
            </p>
          )}
          <div className="mt-5">
            <OrderTimeline order={order} />
          </div>
          {order.can_cancel && (
            <div className="mt-6 border-t pt-4">
              <Button size="pill" variant="destructive" onClick={() => setConfirming(true)}>
                Cancel order
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">
                You can cancel until the kitchen starts preparing.
              </p>
            </div>
          )}
          <div className="mt-6 border-t pt-4">
            <ReorderButton target={{ order_id: order.order_id }} label="Order this again" />
            <p className="mt-2 text-xs text-muted-foreground">
              Adds these items to your cart after checking them again. You review and confirm before
              anything is ordered.
            </p>
          </div>
        </section>

        <aside
          aria-labelledby="receipt-h"
          data-testid="receipt"
          className="relative h-fit rounded-[20px] border bg-card p-5 pb-6"
        >
          <h2 id="receipt-h" className="text-xl font-semibold">
            Receipt
          </h2>
          <p className="num text-xs text-muted-foreground">
            {order.restaurant.name} · #{order.order_id.slice(0, 8)}
          </p>
          <ul className="num mt-3 space-y-1 text-sm">
            {order.items.map((i) => (
              <li key={i.dish_id} className="flex justify-between gap-3">
                <span>
                  {i.quantity}× {i.name}
                </span>
                <span>{rupees(i.line_total_rupees)}</span>
              </li>
            ))}
          </ul>
          <dl className="num mt-3 space-y-1.5 border-t border-dashed pt-3 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <dt>Delivery</dt>
              <dd>{rupees(order.delivery_fee_rupees)}</dd>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <dt>GST (5%)</dt>
              <dd>{rupees(order.taxes_rupees)}</dd>
            </div>
            <div className="flex justify-between border-t border-dashed pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd>{rupees(order.total_rupees)}</dd>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <dt>Payment</dt>
              <dd data-testid="payment-status">
                {PAYMENT_STATUS_LABEL[order.payment_status] ?? order.payment_status}
              </dd>
            </div>
          </dl>
          {order.acknowledgements.map((a) => (
            <p key={a} className="mt-3 text-xs text-muted-foreground">
              {ACK_DONE[a] ?? a}
            </p>
          ))}
        </aside>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Cancel this order?"
        description={`${order.restaurant.name}, ${rupees(order.total_rupees)}. This can't be undone.${order.payment_method === "ONLINE" ? " Your online payment will be refunded in full." : ""}`}
        confirmLabel="Cancel order"
        destructive
        busy={busy}
        onConfirm={() => void doCancel()}
      />
    </div>
  );
}
