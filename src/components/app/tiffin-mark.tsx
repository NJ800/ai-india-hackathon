"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Genie's mark: a steel tiffin, drawn (redesign v3 §5).
 * - idle: closed
 * - listening: the lid lifts, following the microphone `level` (0–1) in voice mode
 * - working: the tiers slide, while real tool steps run
 * - done: the lid opens and steam rises
 * Movement pauses off screen and stops under reduced motion (the states stay
 * distinct by position). The words next to it carry the meaning.
 */
export type TiffinState = "idle" | "listening" | "working" | "done";

const LABEL: Record<TiffinState, string> = {
  idle: "Genie",
  listening: "Genie is listening",
  working: "Genie is working",
  done: "Genie is done",
};

export function TiffinMark({
  state = "idle",
  level = 0,
  className,
  decorative = false,
}: {
  state?: TiffinState;
  /** Microphone level 0–1, used while listening. */
  level?: number;
  className?: string;
  /** True when a visible label beside it already says the state. */
  decorative?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOffscreen(!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <svg
      ref={ref}
      viewBox="0 0 48 48"
      data-testid="tiffin-mark"
      data-state={state}
      data-offscreen={offscreen || undefined}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : LABEL[state]}
      className={cn("tiffin size-10", className)}
      style={{ "--level": Math.max(0, Math.min(1, level)) } as React.CSSProperties}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Steam: only when done. */}
      <g className="tiffin-steam" strokeWidth="1.6">
        <path d="M20 9c-1.4-1.6 1.4-2.8 0-4.6" />
        <path d="M26 9c-1.4-1.6 1.4-2.8 0-4.6" />
      </g>
      {/* The clamp: two side bars and the latch, holding the tiers. */}
      <path d="M10.5 20v21M37.5 20v21M10.5 41h27" />
      <g className="tiffin-tier tiffin-tier-1">
        <rect x="13" y="19" width="22" height="7" rx="2.5" className="fill-surface-3" />
        <path d="M13 22.5h-2.5M35 22.5h2.5" />
      </g>
      <g className="tiffin-tier tiffin-tier-2">
        <rect x="13" y="26.5" width="22" height="7" rx="2.5" className="fill-surface-3" />
        <path d="M13 30h-2.5M35 30h2.5" />
      </g>
      <g className="tiffin-tier tiffin-tier-3">
        <rect x="13" y="34" width="22" height="7" rx="2.5" className="fill-surface-3" />
      </g>
      {/* The lid with its knob: it lifts, and opens when done. */}
      <g className="tiffin-lid">
        <path d="M12.5 18.5c1.5-4.5 6-6.5 11.5-6.5s10 2 11.5 6.5z" className="fill-surface-3" />
        <path d="M22 12v-1.5a2 2 0 014 0V12" />
      </g>
    </svg>
  );
}
