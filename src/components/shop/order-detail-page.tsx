"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ConfirmDialog, ErrorState, ListSkeleton } from "../app/bits";
import { StageIcon } from "../app/food-icons";
import { istDateTime, rupees } from "../app/format";
import { RollingNumber } from "../app/rolling-number";
import { Stamp } from "../app/stamp";
import { Ticket } from "../app/ticket";
import { isActiveOrder, minutesLeft, stageProgress } from "../app/ticket-model";
import { ReorderButton } from "./reorder";
import { orderHeadline, OrderTimeline, useNow, useOrder } from "../app/order-tracking";
import { PAYMENT_STATUS_LABEL } from "../app/payments";
import { PriceSummary } from "../app/price-summary";
import { RouteMap } from "../app/route-map";

const ACK_DONE: Record<string, string> = {
  over_budget: "You confirmed this order was over your budget.",
  high_value: "You confirmed this order was over ₹2,000.",
};

export function OrderDetailPage({ orderId }: { orderId: string }) {
  const { order, error, loaded, cancel } = useOrder(orderId);
  const now = useNow(15_000);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelFailed, setCancelFailed] = useState<string | null>(null);
  // The stamp lands only when the status changes while the page is open.
  const [landed, setLanded] = useState(false);

  async function doCancel() {
    setBusy(true);
    setCancelFailed(null);
    const err = await cancel();
    setBusy(false);
    setConfirming(false);
    if (err) {
      setCancelFailed(err);
      toast.error(err);
    } else {
      setLanded(true);
      toast.success("Order cancelled");
    }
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

  const minutes = minutesLeft(order, now);
  const cancelled = order.status === "CANCELLED";

  return (
    <div>
      {back}
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-section">{order.restaurant.name}</h1>
          <p className="num mt-1 text-sm text-muted-foreground">
            #{order.order_id.slice(0, 8)} · placed {istDateTime(order.placed_at)} IST
          </p>
        </div>
        <Stamp status={order.status} land={landed} data-testid="order-status" />
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section
          aria-labelledby="progress-h"
          className="rounded-[20px] bg-surface-2 p-5"
          aria-live="polite"
        >
          {/* Minutes and status first: the one thing someone opens this page to learn. */}
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              {minutes !== null && (
                <p className="font-heading num text-[clamp(2.6rem,7vw,3.6rem)] leading-none font-[750]">
                  <span data-testid="minutes-left">
                    <RollingNumber text={String(minutes)} />
                  </span>
                  <span className="ml-1.5 text-lg font-[650] text-muted-foreground">min</span>
                </p>
              )}
              <h2
                id="progress-h"
                className={cn(
                  "mt-2 flex items-center gap-2 text-xl font-semibold",
                  cancelled && "text-muted-foreground",
                )}
              >
                <StageIcon stage={order.status} className="size-6 shrink-0" />
                {orderHeadline(order)} IST
              </h2>
            </div>
          </div>
          {!cancelled && (
            <div
              role="progressbar"
              aria-label="Order progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(stageProgress(order.status) * 100)}
              className="mt-4 h-2 overflow-hidden rounded-full bg-surface-3"
            >
              <span
                className={cn(
                  "block h-full origin-left rounded-full transition-transform duration-300",
                  order.status === "DELIVERED" ? "bg-success" : "bg-live",
                )}
                style={{ transform: `scaleX(${stageProgress(order.status)})` }}
              />
            </div>
          )}

          <div className="mt-5">
            <RouteMap order={order} />
          </div>
          <div className="mt-5">
            <OrderTimeline order={order} />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-dashed pt-4">
            {order.can_cancel && (
              <Button
                size="pill"
                variant="destructive"
                className="h-11"
                onClick={() => setConfirming(true)}
              >
                Cancel order
              </Button>
            )}
            <ReorderButton target={{ order_id: order.order_id }} label="Order this again" />
          </div>
          {order.can_cancel ? (
            <p className="mt-2 text-xs text-muted-foreground">
              You can cancel until the kitchen starts preparing.
            </p>
          ) : (
            isActiveOrder(order.status) && (
              <p className="mt-2 text-xs text-muted-foreground" data-testid="cancel-closed">
                The kitchen has started, so this order can no longer be cancelled.
              </p>
            )
          )}
          {cancelFailed && (
            <p role="alert" className="mt-2 text-sm text-destructive" data-testid="cancel-failed">
              Couldn&apos;t cancel: {cancelFailed}
            </p>
          )}
        </section>

        <aside aria-labelledby="receipt-h" data-testid="receipt" className="h-fit">
          <Ticket
            variant={cancelled ? "cancelled" : order.status === "DELIVERED" ? "past" : "live"}
            title="Receipt"
            titleAs="h2"
            titleId="receipt-h"
            meta={`${order.items.reduce((n, i) => n + i.quantity, 0)} items · ${order.restaurant.name}`}
            footer={
              <>
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-[650]">
                    <span>
                      Total{" "}
                      <span className="text-xs font-normal text-muted-foreground group-open:hidden">
                        (show breakdown)
                      </span>
                    </span>
                    <span className="font-heading num text-lg">{rupees(order.total_rupees)}</span>
                  </summary>
                  <PriceSummary price={order} className="pt-1" />
                </details>
                <dl className="mt-2 text-sm">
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
              </>
            }
          >
            {order.items.map((i) => (
              <li key={i.dish_id} className="num flex justify-between gap-3 text-sm">
                <span className="min-w-0">
                  {i.quantity}× {i.name}
                </span>
                <span>{rupees(i.line_total_rupees)}</span>
              </li>
            ))}
          </Ticket>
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
