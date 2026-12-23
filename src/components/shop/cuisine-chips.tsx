"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CUISINE_TINT, CuisineIcon } from "../app/cuisine-icons";
import { CUISINES } from "../app/cuisine-image";

/**
 * One row of cuisine chips (design v2): replaces the photo circles and the
 * cuisine dropdown. The selected chip gets a brinjal pill that slides to it.
 * Clicking the selected cuisine again clears it ("All").
 */
export function CuisineChips({
  value,
  onChange,
}: {
  value: string;
  onChange: (cuisine: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [moved, setMoved] = useState(false);
  const active = value || "All";

  // Measure the selected chip; the pill follows with a CSS transition (none on first paint).
  useLayoutEffect(() => {
    const measure = () => {
      // The <li> is the button's offset parent; the pill lives in the <ul>, so measure the <li>.
      const li = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.parentElement;
      if (li) setPill({ x: li.offsetLeft, y: li.offsetTop, w: li.offsetWidth, h: li.offsetHeight });
    };
    measure();
    void document.fonts?.ready.then(measure);
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [active]);

  return (
    <nav aria-label="Cuisines" className="mt-4 sm:mt-5">
      <ul
        ref={list}
        className="relative -mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]"
      >
        {pill && (
          <li
            aria-hidden
            className={cn(
              "pointer-events-none absolute top-0 left-0 rounded-full bg-primary",
              moved && "transition-[transform,width] duration-300 ease-[var(--ease-out-soft)]",
            )}
            style={{
              transform: `translate(${pill.x}px, ${pill.y}px)`,
              width: pill.w,
              height: pill.h,
            }}
          />
        )}
        {["All", ...CUISINES].map((c) => {
          const on = c === active;
          return (
            <li key={c} className="relative flex-none">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setMoved(true);
                  onChange(c === "All" || on ? "" : c);
                }}
                className={cn(
                  "flex min-h-12 items-center gap-2 rounded-full py-1.5 pr-4 pl-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/60",
                  on ? "text-primary-foreground" : "hover:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "grid size-9 place-items-center rounded-full text-foreground",
                    CUISINE_TINT[c],
                  )}
                >
                  <CuisineIcon cuisine={c} className="size-5" />
                </span>
                {c}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
