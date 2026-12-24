"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, type OrderSummary } from "../api";
import { cn } from "@/lib/utils";
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from "../app/bits";
import { StageIcon } from "../app/food-icons";
import { Photo, PhotoPlaceholder } from "../app/photo";
import { ScenePhoto } from "../app/scene-photo";
import { dishImage } from "../app/pick-image";
import { Stamp } from "../app/stamp";
import { Ticket } from "../app/ticket";
import { isActiveOrder, stageProgress } from "../app/ticket-model";
import { ordersCountText, ORDERS_LIMIT } from "./orders-count";
import { ReorderButton } from "./reorder";
import { istDateTime, ORDER_STATUS_LABEL, rupees } from "../app/format";

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    void api<{ orders: OrderSummary[] }>(`/api/orders/history?limit=${ORDERS_LIMIT}`).then((r) => {
      if (!live) return;
      if (r.ok) {
        setOrders(r.data.orders);
        setError(null);
      } else setError(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [retry]);

  return (
    <div>
      <PageHeader
        title="Orders"
        description={orders ? ordersCountText(orders.length) : undefined}
      />
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setError(null);
            setRetry((n) => n + 1);
          }}
        />
      ) : !orders ? (
        <ListSkeleton rows={4} />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No orders yet"
          art={
            <ScenePhoto id="uttapam" sizes="200px" className="w-48 rounded-photo sm:w-56" />
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild size="pill" className="h-11">
                <Link href="/">Browse restaurants</Link>
              </Button>
              <Button asChild size="pill" variant="outline" className="h-11">
                <Link href="/genie">Ask Genie</Link>
              </Button>
            </div>
          }
        >
          Orders you place here or through Genie show up in this list.
        </EmptyState>
      ) : (
        <ul className="space-y-3" data-testid="order-list">
          {orders.map((o) =>
            isActiveOrder(o.status) ? (
              <LiveOrderRow key={o.order_id} order={o} />
            ) : (
              <PastOrderRow key={o.order_id} order={o} />
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function OrderThumb({ order, size }: { order: OrderSummary; size: "lg" | "sm" }) {
  const first = order.items[0];
  const photo = first ? dishImage({ name: first.name, allowed: true }) : null;
  const box = size === "lg" ? "size-20 sm:size-24" : "size-14";
  return (
    <div className={cn("relative shrink-0 overflow-hidden rounded-photo", box)}>
      {photo ? (
        <Photo
          photo={photo}
          sizes={size === "lg" ? "96px" : "56px"}
          alt=""
          className="size-full object-cover"
        />
      ) : (
        <PhotoPlaceholder cuisine="North Indian" className="size-full" />
      )}
    </div>
  );
}

const itemsLine = (o: OrderSummary) => o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ");

/** An order still on its way: a large ticket, the real stage and its progress, and Track. */
function LiveOrderRow({ order: o }: { order: OrderSummary }) {
  return (
    <Ticket
      as="li"
      variant="live"
      data-testid="live-order-row"
      title={o.restaurant.name}
      meta={`${istDateTime(o.placed_at)} · #${o.order_id.slice(0, 8)}`}
      stamp={<Stamp status={o.status} />}
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="font-heading num text-lg font-[700]">{rupees(o.total_rupees)}</span>
          <Button asChild size="pill" className="h-11 bg-action text-action-ink hover:bg-action/90">
            <Link href={`/orders/${o.order_id}`}>Track order</Link>
          </Button>
        </div>
      }
    >
      <li className="flex items-center gap-4">
        <OrderThumb order={o} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-[650]">
            <StageIcon stage={o.status} className="size-5 shrink-0" />
            {ORDER_STATUS_LABEL[o.status] ?? o.status}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{itemsLine(o)}</p>
          <div
            role="progressbar"
            aria-label={`${o.restaurant.name} order progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(stageProgress(o.status) * 100)}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3"
          >
            <span
              className="block h-full origin-left rounded-full bg-live"
              style={{ transform: `scaleX(${stageProgress(o.status)})` }}
            />
          </div>
        </div>
      </li>
    </Ticket>
  );
}

/** A finished order: a slim ticket row. Cancelled ones are muted and stamped. */
function PastOrderRow({ order: o }: { order: OrderSummary }) {
  const cancelled = o.status === "CANCELLED";
  return (
    <li
      data-testid="past-order-row"
      className={cn(
        "flex items-center gap-2 rounded-[14px] bg-surface-2 pr-3",
        cancelled && "opacity-80",
      )}
    >
      <Link
        href={`/orders/${o.order_id}`}
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-[14px] p-3 transition-colors hover:bg-surface-3 focus-visible:bg-surface-3 focus-visible:outline-none"
      >
        <div className={cn(cancelled && "grayscale")}>
          <OrderThumb order={o} size="sm" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{o.restaurant.name}</span>
            <Stamp status={o.status} className="text-[0.65rem]" />
          </div>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">{itemsLine(o)}</p>
          <p className="num mt-0.5 text-xs text-muted-foreground">
            {istDateTime(o.placed_at)} · #{o.order_id.slice(0, 8)}
          </p>
        </div>
        <span className={cn("num text-sm font-medium", cancelled && "line-through decoration-1")}>
          {rupees(o.total_rupees)}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
      <ReorderButton target={{ order_id: o.order_id }} className="h-11 shrink-0" />
    </li>
  );
}
