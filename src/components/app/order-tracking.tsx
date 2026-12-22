"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { api, type OrderView } from "../api";
import { istTime, ORDER_STATUS_LABEL } from "./format";

const POLL_MS = 3000;
const FINAL = new Set(["DELIVERED", "CANCELLED"]);

/**
 * Order tracking (G3). Polls GET /api/orders/:id every 3 s until the order is
 * delivered or cancelled. Status is computed on the server from the stored
 * schedule, so polling is all it takes: no worker, no long-lived stream.
 * With no `orderId`, it follows the user's latest order, if any.
 */
export function useOrder(orderId: string | null) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    // No id: look up the latest order in the history (an empty list, not a 404, when there's none).
    const id: Promise<string | null> = orderId
      ? Promise.resolve(orderId)
      : api<{ orders: { order_id: string }[] }>("/api/orders/history?limit=1").then((r) =>
          r.ok ? (r.data.orders[0]?.order_id ?? null) : null,
        );
    void id.then(async (resolved) => {
      if (!resolved) {
        if (live) setLoaded(true);
        return;
      }
      const r = await api<OrderView>(`/api/orders/${encodeURIComponent(resolved)}`);
      if (!live) return;
      setLoaded(true);
      if (r.ok) {
        setOrder(r.data);
        setError(null);
      } else {
        setOrder(null);
        setError({ status: r.status, message: r.error.message });
      }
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

  const cancel = useCallback(async (): Promise<string | null> => {
    if (!order) return null;
    const r = await api<OrderView>(`/api/orders/${encodeURIComponent(order.order_id)}/cancel`, {
      method: "POST",
      body: {},
    });
    if (r.ok) {
      setOrder(r.data);
      return null;
    }
    setTick((n) => n + 1); // the status may have moved on: show the real one
    return r.error.message;
  }, [order]);

  return { order, error, loaded, cancel };
}

/** Vertical status timeline. Reached steps are filled; times are IST. */
export function OrderTimeline({ order, compact }: { order: OrderView; compact?: boolean }) {
  const current = [...order.timeline].reverse().find((s) => s.reached)?.status;
  return (
    <ol
      className={cn("relative", compact ? "space-y-1.5" : "space-y-3")}
      aria-label="Order progress"
    >
      {order.timeline.map((s, i) => {
        const last = i === order.timeline.length - 1;
        const isCurrent = s.status === current;
        const cancelled = s.status === "CANCELLED";
        return (
          <li key={s.status} className="relative flex items-start gap-3">
            {!last && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-4 left-[7px] w-px",
                  compact ? "h-[calc(100%-0.25rem)]" : "h-[calc(100%-0.25rem)]",
                  s.reached ? "bg-success/60" : "bg-border",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative z-10 mt-0.5 flex size-[15px] shrink-0 items-center justify-center rounded-full border",
                s.reached && !cancelled && "border-success bg-success text-white",
                s.reached && cancelled && "border-muted-foreground bg-muted-foreground text-white",
                !s.reached && "border-border bg-card",
              )}
            >
              {s.reached && <Check className="size-2.5" strokeWidth={3} />}
            </span>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 text-sm">
              <span
                className={cn(
                  !s.reached && "text-muted-foreground",
                  isCurrent && "font-medium",
                  compact && "text-xs",
                )}
              >
                {ORDER_STATUS_LABEL[s.status] ?? s.status}
                {isCurrent && <span className="sr-only"> (current)</span>}
              </span>
              <span className={cn("num text-xs text-muted-foreground", compact && "text-[11px]")}>
                {s.reached ? istTime(s.at) : `~${istTime(s.at)}`}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
