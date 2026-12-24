"use client";

import { Home, Store } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

/** Which picture the real status calls for. */
export function stageScene(status: string): "cooking" | "riding" | "delivered" | "cancelled" {
  if (status === "CANCELLED") return "cancelled";
  if (status === "DELIVERED") return "delivered";
  if (status === "OUT_FOR_DELIVERY") return "riding";
  return "cooking";
}

/**
 * The stage picture: one drawn route that changes with the real status
 * (redesign v3 §8). Cooking: a pan steams over the kitchen while the scooter
 * waits. Riding: the scooter eases along by elapsed time. Delivered: the bag is
 * at the door. Cancelled: the route only. Not a live map, and it says so.
 * Looping steam pauses off screen and stops under reduced motion.
 */
export function RouteMap({ order }: { order: OrderView }) {
  const now = useNow(5000);
  const scene = stageScene(order.status);
  const ref = useRef<HTMLElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOffscreen(!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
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
    <figure
      ref={ref}
      data-testid="route-map"
      data-scene={scene}
      data-offscreen={offscreen || undefined}
      className="overflow-hidden rounded-photo bg-green-band text-green-ink"
    >
      <svg
        viewBox="0 0 320 120"
        className="block h-[clamp(7rem,13vw,9.5rem)] w-full"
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
        {scene === "cooking" && (
          <g data-testid="scene-cooking" transform={`translate(${P0[0] - 9} ${P0[1] - 36})`}>
            {/* A pan on the kitchen, steaming while the order is prepared. */}
            <path d="M0 12h18c0 3.3-2.7 6-6 6H6c-3.3 0-6-2.7-6-6z" className="fill-card" />
            <path d="M18 13l6-2" className="stroke-card" strokeWidth="2.5" strokeLinecap="round" />
            <g
              className={order.status === "PREPARING" ? "scene-steam" : undefined}
              fill="none"
              strokeWidth="1.6"
              strokeLinecap="round"
              stroke="currentColor"
              opacity="0.7"
            >
              <path d="M5 8c-1.2-1.4 1.2-2.4 0-4" />
              <path d="M9.5 8c-1.2-1.4 1.2-2.4 0-4" />
              <path d="M14 8c-1.2-1.4 1.2-2.4 0-4" />
            </g>
          </g>
        )}
        {scene === "delivered" && (
          <g data-testid="scene-delivered" transform={`translate(${P3[0] + 14} ${P3[1] - 4})`}>
            {/* The bag, at the door. */}
            <path d="M0 6h14l-1.2 13H1.2z" className="fill-card" />
            <path
              d="M4 6c0-3 1.3-5 3-5s3 2 3 5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
          </g>
        )}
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
      <figcaption className="px-4 pb-3 text-xs text-green-ink/85">
        The route is a drawing, timed from the order. It isn&apos;t a live map.
      </figcaption>
    </figure>
  );
}
