/** Line icons and soft tints per cuisine (design v2): the chips and the photo placeholder. */
import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  All: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  "South Indian": (
    <>
      <path d="M4 18L15 4c4 2 6 7 4 12z" />
      <path d="M8 18c2-5 5-8 9-9" />
    </>
  ),
  "North Indian": (
    <>
      <path d="M4 11h16a8 8 0 01-16 0z" />
      <path d="M9 4c-1 1.5 1 2.5 0 4M14 4c-1 1.5 1 2.5 0 4" />
    </>
  ),
  Biryani: (
    <>
      <path d="M5 10h14l-1.5 8a2 2 0 01-2 2h-7a2 2 0 01-2-2z" />
      <path d="M4 10c0-3 4-5 8-5s8 2 8 5M12 5V3" />
    </>
  ),
  Chinese: (
    <>
      <path d="M4 12h16a8 8 0 01-16 0z" />
      <path d="M8 12V7m4 5V6m4 6V7M13 3l7-1M13 6l7-1" />
    </>
  ),
  "Street Food": (
    <>
      <path d="M5 13a7 7 0 0114 0z" />
      <path d="M4 16h16M6 19h12" />
    </>
  ),
  Seafood: (
    <>
      <path d="M3 12c4-6 11-6 15 0-4 6-11 6-15 0z" />
      <path d="M18 12l3-4v8zM8 11.5v.01" />
    </>
  ),
  Healthy: (
    <>
      <path d="M5 19C4 10 10 4 20 4c0 10-6 16-15 15z" />
      <path d="M5 19c3-5 6-8 10-10" />
    </>
  ),
  Desserts: (
    <>
      <circle cx="8.5" cy="14" r="4.5" />
      <circle cx="16" cy="14" r="4.5" />
      <circle cx="12" cy="7.5" r="4" />
    </>
  ),
};

/** Tint behind each cuisine's icon. Decoration only. */
export const CUISINE_TINT: Record<string, string> = {
  All: "bg-muted",
  "South Indian": "bg-saffron-soft",
  "North Indian": "bg-chilli-soft",
  Biryani: "bg-turmeric-soft",
  Chinese: "bg-chilli-soft",
  "Street Food": "bg-saffron-soft",
  Seafood: "bg-mint-soft",
  Healthy: "bg-mint-soft",
  Desserts: "bg-turmeric-soft",
};

export function CuisineIcon({ cuisine, className }: { cuisine: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {PATHS[cuisine] ?? PATHS.All}
    </svg>
  );
}
