"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, type OrderSummary } from "../api";
import { EmptyState, ErrorState, ListSkeleton, PageHeader, StatusBadge } from "../app/bits";
import { ordersCountText, ORDERS_LIMIT } from "./orders-count";
import { ReorderButton } from "./reorder";
import { istDateTime, rupees } from "../app/format";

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
          action={
            <Button asChild size="pill">
              <Link href="/">Browse restaurants</Link>
            </Button>
          }
        >
          Orders you place here or through Genie show up in this list.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card" data-testid="order-list">
          {orders.map((o) => (
            <li key={o.order_id} className="flex items-center gap-2 pr-3">
              <Link
                href={`/orders/${o.order_id}`}
                className="group flex min-w-0 flex-1 items-center gap-4 px-4 py-4 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{o.restaurant.name}</span>
                    <StatusBadge status={o.status} />
                  </div>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">
                    {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                  </p>
                  <p className="num mt-0.5 text-xs text-muted-foreground">
                    {istDateTime(o.placed_at)} · #{o.order_id.slice(0, 8)}
                  </p>
                </div>
                <span className="num text-sm font-medium">{rupees(o.total_rupees)}</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
              <ReorderButton target={{ order_id: o.order_id }} className="shrink-0" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
