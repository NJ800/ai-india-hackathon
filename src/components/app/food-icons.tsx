/**
 * Twiggy's food icon set (redesign v3): order stages and spice, drawn like the
 * cuisine icons (cuisine-icons.tsx): 24-unit box, 1.75 stroke, round caps and
 * slightly loose curves, so the whole set reads as one hand. Decorative: the
 * words next to them carry the meaning.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const STAGE_PATHS: Record<string, ReactNode> = {
  // A kitchen ticket with a torn bottom edge.
  PLACED: (
    <>
      <path d="M7 3.5h10v15.2l-1.7-1.3-1.6 1.4-1.7-1.4-1.7 1.4-1.6-1.4L7 18.7z" />
      <path d="M9.6 8h4.8M9.6 11h4.8M9.6 14h2.6" />
    </>
  ),
  // The kitchen took it: a chef's cap.
  ACCEPTED: (
    <>
      <path d="M7.5 14.5c-2.6-.4-4-2.4-3.5-4.6.5-2 2.6-3 4.6-2.4C9.3 5.3 10.6 4 12 4s2.8 1.2 3.4 3.5c2-.6 4.1.4 4.6 2.4.5 2.2-.9 4.2-3.5 4.6" />
      <path d="M7.5 13.6v5.4h9v-5.4M7.6 16.3h8.8" />
    </>
  ),
  // A pan on the flame, steaming.
  PREPARING: (
    <>
      <path d="M3.5 13h13c0 3-2.4 5.3-5.3 5.3H8.8C5.9 18.3 3.5 16 3.5 13z" />
      <path d="M16.5 13.6l4-1.3" />
      <path d="M8 9.8c-.8-1 .8-1.9 0-3M11.2 9.8c-.8-1 .8-1.9 0-3" />
    </>
  ),
  // The rider on a scooter.
  OUT_FOR_DELIVERY: (
    <>
      <circle cx="6.5" cy="17" r="2.3" />
      <circle cx="17.5" cy="17" r="2.3" />
      <path d="M8.8 17h6.4l-1.6-5.5H10M13.6 11.5l1.4-3.8h2.2M17.5 14.7l-1.3-4.5" />
      <path d="M4 11.5h4.6" />
    </>
  ),
  // The bag at the door.
  DELIVERED: (
    <>
      <path d="M4 20.5h16M6 20.5V4.5h7v16" />
      <path d="M11 12.5h.01" />
      <path d="M14.5 13h5.3l-.6 7.5h-4.1z" />
      <path d="M15.8 13c0-1.6.6-2.5 1.4-2.5s1.4.9 1.4 2.5" />
    </>
  ),
  // The ticket, torn in two.
  CANCELLED: (
    <>
      <path d="M7 3.5h10v6.2l-2 1.4 1.4 1.2-1.6 1.2L17 15v4.5H7V15l1.7-1.6-1.3-1.1 1.4-1.2L7 9.7z" />
      <path d="M9.6 7.5h4.8M9.6 17h4.8" />
    </>
  ),
};

/** The icon for an order stage (PLACED … DELIVERED, CANCELLED). */
export function StageIcon({ stage, className }: { stage: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-5", className)}
    >
      {STAGE_PATHS[stage] ?? STAGE_PATHS.PLACED}
    </svg>
  );
}

/** One chilli. `filled` for the heat it has, outline for the heat it doesn't. */
export function ChilliIcon({ filled = true, className }: { filled?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-4", className)}
    >
      <path
        d="M14.6 8.4c2.7 1.5 3.4 5.3 1.2 8.4-2 2.8-6 4.2-10.3 3.6 3.4-1.4 5.4-3.8 6-7 .4-2.3 1.2-4.6 3.1-5z"
        fill={filled ? "currentColor" : "none"}
      />
      <path d="M14.6 8.4c.3-1.6 1.4-2.8 3-3.4M14.6 8.4c1.1-.4 2.3-.2 3 .5" fill="none" />
    </svg>
  );
}

/**
 * Spice as up to three chillies, from the dataset's 0–5 level: 0 none,
 * 1–2 one, 3 two, 4–5 three. The label says the real level.
 */
export function chilliCount(level: number): number {
  if (level <= 0) return 0;
  if (level <= 2) return 1;
  if (level === 3) return 2;
  return 3;
}

export function SpiceMeter({ level, className }: { level: number; className?: string }) {
  const n = chilliCount(level);
  const label = level <= 0 ? "Not spicy" : `Spice ${level} of 5`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn("inline-flex items-center text-chilli", className)}
    >
      {n === 0 ? (
        <ChilliIcon filled={false} className="text-muted-foreground" />
      ) : (
        Array.from({ length: n }, (_, i) => <ChilliIcon key={i} />)
      )}
    </span>
  );
}
