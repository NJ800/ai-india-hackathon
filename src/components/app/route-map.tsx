"use client";

import { Home, Store } from "lucide-react";
import { useEffect, useState } from "react";
import type { OrderView } from "../api";
import { useNow } from "./order-tracking";

/** The route: one cubic curve from the restaurant (left) to home (right), in a 320×120 box. */
const P0 = [28, 86] as const;
const P1 = [110, 6] as const;
const P2 = [200, 118] as const;
const P3 = [292, 34] as const;
const PATH = `M${P0} C${P1} ${P2} ${P3}`;

function pointAt(t: number): [number, number] {
  const u = 1 - t;
  const f = (i: 0 | 1) =>
    u * u * u * P0[i] + 3 * u * u * t * P1[i] + 3 * u * t * t * P2[i] + t * t * t * P3[i];
  return [f(0), f(1)];
}

/**
 * Share of the ride done. The scooter waits at the restaurant until the order
 * is out for delivery, then moves by elapsed time from that moment to the
 * (expected) delivery. Status decides whether it moves; the clock only says how far.
 */
export function routeShare(
  order: Pick<OrderView, "status" | "placed_at" | "expected_delivery_at" | "timeline">,
  now: number,
): number {
  if (order.status === "DELIVERED") return 1;
  if (order.status !== "OUT_FOR_DELIVERY") return 0;
  const start = Date.parse(
    order.timeline.find((s) => s.status === "OUT_FOR_DELIVERY")?.at ?? order.placed_at,
  );
  const end = Date.parse(
    order.timeline.find((s) => s.status === "DELIVERED")?.at ?? order.expected_delivery_at,
  );
  if (!(end > start)) return 0;
  return Math.max(0, Math.min(1, (now - start) / (end - start)));
}

/**
 * A drawn route, timed from the order (BRIEF_V2 step 7). Not a live map, and it
 * says so. The line fills and the scooter eases to where elapsed time puts it,
 * then rests. A cancelled order shows the route only: no scooter, no fill.
 */
export function RouteMap({ order }: { order: OrderView }) {
  const now = useNow(5000);
  const cancelled = order.status === "CANCELLED";
  const share = cancelled ? 0 : routeShare(order, now);
  // First paint at the start, then move: the fill and the scooter travel once on arrival.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setShown(share), 60);
    return () => clearTimeout(t);
  }, [share]);
  const [x, y] = pointAt(shown);

  return (
    <figure data-testid="route-map" className="overflow-hidden rounded-[20px] bg-mint-soft">
      <svg
        viewBox="0 0 320 120"
        className="block h-[clamp(8.5rem,16vw,12rem)] w-full"
        role="img"
        aria-label={
          cancelled
            ? "Route drawing. The order was cancelled."
            : order.status === "DELIVERED"
              ? "Route drawing. The order was delivered."
              : order.status === "OUT_FOR_DELIVERY"
                ? `Route drawing, about ${Math.round(share * 100)}% of the way, by time.`
                : "Route drawing. The order is still at the restaurant."
        }
      >
        <path d={PATH} fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-card" />
        <path
          d={PATH}
          fill="none"
          strokeWidth="2"
          strokeDasharray="2 6"
          strokeLinecap="round"
          className="stroke-muted-foreground/50"
        />
        {!cancelled && (
          <path
            d={PATH}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - shown}
            className="route-fill stroke-saffron"
          />
        )}
        <g transform={`translate(${P0[0] - 11} ${P0[1] - 11})`}>
          <rect width="22" height="22" rx="7" className="fill-card" />
          <Store x="4" y="4" width="14" height="14" className="text-foreground" aria-hidden />
        </g>
        <g transform={`translate(${P3[0] - 11} ${P3[1] - 11})`}>
          <rect width="22" height="22" rx="7" className="fill-card" />
          <Home x="4" y="4" width="14" height="14" className="text-foreground" aria-hidden />
        </g>
        {!cancelled && (
          <g
            data-testid="route-scooter"
            className="route-scooter"
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            <circle r="9" className="fill-primary" />
            {/* A scooter, simplified: two wheels and a seat. */}
            <g
              className="stroke-primary-foreground"
              fill="none"
              strokeWidth="1.4"
              strokeLinecap="round"
            >
              <circle cx="-3.5" cy="2.5" r="1.8" />
              <circle cx="3.5" cy="2.5" r="1.8" />
              <path d="M-3.5 2.5 L-1 -2.5 H2.5 L3.5 2.5 M-1 -2.5 H-3" />
            </g>
          </g>
        )}
      </svg>
      <figcaption className="px-4 pb-3 text-xs text-foreground/75">
        The route is a drawing, timed from the order. It isn&apos;t a live map.
      </figcaption>
    </figure>
  );
}
