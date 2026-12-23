"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { api, type OrderView } from "../api";
import { istTime, ORDER_STATUS_LABEL } from "./format";

const POLL_MS = 3000;
const FINAL = new Set(["DELIVERED", "CANCELLED"]);

/**
 * Order tracking (G3). Loads GET /api/orders/:id once, then follows the order live
 * over Server-Sent Events (GET /api/orders/:id/events) until it is delivered or
 * cancelled. When the browser has no EventSource, or the server refuses the
 * stream, it polls GET /api/orders/:id every 3 s instead.
 * With no `orderId`, it follows the user's latest order, if any.
 */
export function useOrder(orderId: string | null) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const [streamFailed, setStreamFailed] = useState(false);

  // The order to follow live: set while it can still change.
  const liveId = order && !FINAL.has(order.status) ? order.order_id : null;
  const streaming = liveId !== null && !streamFailed && typeof EventSource !== "undefined";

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

  useEffect(() => {
    if (!liveId || streamFailed || typeof EventSource === "undefined") return;
    const source = new EventSource(`/api/orders/${encodeURIComponent(liveId)}/events`);
    source.addEventListener("order", (event) => {
      const next = JSON.parse((event as MessageEvent<string>).data) as OrderView;
      setOrder(next);
      setError(null);
      if (FINAL.has(next.status)) source.close();
    });
    // A dropped connection reconnects by itself; a refused one (an error status) is CLOSED.
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) setStreamFailed(true);
    };
    return () => source.close();
  }, [liveId, streamFailed]);

  // Polling, only while there is no live stream.
  const status = order?.status;
  useEffect(() => {
    if (!status || FINAL.has(status) || streaming) return;
    const t = setTimeout(() => setTick((n) => n + 1), POLL_MS);
    return () => clearTimeout(t);
  }, [status, tick, streaming]);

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

/**
 * The title of an order: when it arrives, or what happened to it. A cancelled
 * order never shows an arrival time (design brief §1 #7).
 */
export function orderHeadline(
  order: Pick<OrderView, "status" | "cancelled_at" | "expected_delivery_at" | "timeline">,
): string {
  if (order.status === "CANCELLED") {
    return order.cancelled_at ? `Cancelled at ${istTime(order.cancelled_at)}` : "Cancelled";
  }
  if (order.status === "DELIVERED") {
    const at = order.timeline.find((s) => s.status === "DELIVERED")?.at;
    return at ? `Delivered at ${istTime(at)}` : "Delivered";
  }
  return `Arriving about ${istTime(order.expected_delivery_at)}`;
}

/** The clock for progress lines; ticks on its own, never read during render. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * Vertical status timeline (BRIEF §5): past steps ticked, the current step a
 * peacock dot with a halo, future steps hollow with "~" times. The line to the
 * next step fills by elapsed time. Delivered is green; cancelled is grey.
 * Times are IST. A real <ol> with aria-current="step".
 */
export function OrderTimeline({ order, compact }: { order: OrderView; compact?: boolean }) {
  const now = useNow(5000);
  const steps = order.timeline;
  const currentIdx = steps.reduce((acc, s, i) => (s.reached ? i : acc), -1);
  const done = order.status === "DELIVERED";
  const cancelled = order.status === "CANCELLED";
  return (
    <ol
      className={cn("relative", compact ? "space-y-1.5" : "space-y-3")}
      aria-label="Order progress"
    >
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const isCurrent = i === currentIdx;
        const next = steps[i + 1];
        // Share of the way from this step to the next, for the current step's line.
        let fill = s.reached && next?.reached ? 1 : 0;
        if (isCurrent && next && !next.reached && !done && !cancelled) {
          const from = Date.parse(s.at);
          const to = Date.parse(next.at);
          fill = to > from ? Math.min(1, Math.max(0, (now - from) / (to - from))) : 0;
        }
        const tone = cancelled ? "bg-muted-foreground" : done ? "bg-success" : "bg-live";
        return (
          <li
            key={s.status}
            className="relative flex items-start gap-3"
            aria-current={isCurrent ? "step" : undefined}
          >
            {!last && (
              <span
                aria-hidden
                className="absolute top-4 left-[7px] h-[calc(100%-0.25rem)] w-0.5 overflow-hidden rounded-full bg-border"
              >
                <span
                  className={cn("block w-full transition-[height] duration-300", tone)}
                  style={{ height: `${fill * 100}%` }}
                />
              </span>
            )}
            <span
              aria-hidden
              className={cn(
                "relative z-10 mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2",
                s.reached && !isCurrent && cn("border-transparent text-white", tone),
                isCurrent &&
                  (done || cancelled
                    ? cn("border-transparent text-white", tone)
                    : "border-live bg-live shadow-[0_0_0_4px_var(--live-soft)]"),
                !s.reached && "border-input bg-card",
              )}
            >
              {s.reached && !(isCurrent && !done && !cancelled) && (
                <Check className="size-2.5" strokeWidth={3} />
              )}
            </span>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 text-sm">
              <span
                className={cn(
                  !s.reached && "text-muted-foreground",
                  isCurrent && "font-[650]",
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
