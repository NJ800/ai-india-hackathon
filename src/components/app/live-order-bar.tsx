"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type OrderSummary, type OrderView } from "../api";
import { StageIcon } from "./food-icons";
import { ORDER_STATUS_LABEL } from "./format";
import { liveBarOrder } from "./live-bar";
import { useNow } from "./order-tracking";
import { useSession } from "./session";
import { minutesLeft } from "./ticket-model";

const REFRESH_MS = 20_000;

/**
 * A slim green band under the header while an order is on its way (redesign v3
 * §8): the real stage, minutes left and a way to tracking. It sits in the page
 * flow, so it never covers a page's own actions, and it stays off pages that
 * already show the order. Refreshes every 20 s while the tab is visible.
 */
export function LiveOrderBar() {
  const pathname = usePathname();
  const { profile } = useSession();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [tick, setTick] = useState(0);
  const now = useNow(15_000);

  useEffect(() => {
    if (!profile) return;
    let live = true;
    void (async () => {
      const h = await api<{ orders: OrderSummary[] }>("/api/orders/history?limit=5");
      if (!live || !h.ok) return;
      const pick = liveBarOrder(h.data.orders, pathname);
      if (!pick) {
        setOrder(null);
        return;
      }
      const r = await api<OrderView>(`/api/orders/${encodeURIComponent(pick.order_id)}`);
      if (live) setOrder(r.ok ? r.data : null);
    })();
    return () => {
      live = false;
    };
  }, [profile, pathname, tick]);

  const showing = order !== null && liveBarOrder([order], pathname) !== null;
  useEffect(() => {
    if (!showing) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [showing]);

  if (!order || !showing) return null;
  const mins = minutesLeft(order, now);
  return (
    <div className="bg-green-band text-green-ink" data-testid="live-order-bar">
      <Link
        href={`/orders/${order.order_id}`}
        className="container-fluid flex min-h-11 items-center gap-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current"
      >
        <StageIcon stage={order.status} className="size-5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-[650]">{ORDER_STATUS_LABEL[order.status] ?? order.status}</span>
          <span className="opacity-85"> · {order.restaurant.name}</span>
        </span>
        {mins !== null && <span className="font-heading num shrink-0 font-[700]">{mins} min</span>}
        <span className="shrink-0 font-[650] underline-offset-2 hover:underline">Track</span>
        <ChevronRight className="size-4 shrink-0" aria-hidden />
      </Link>
    </div>
  );
}
