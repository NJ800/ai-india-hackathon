"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Soft background band behind a rail (decoration only). */
const TONE = {
  mint: "bg-mint-soft",
  turmeric: "bg-turmeric-soft",
} as const;

/**
 * A titled horizontal carousel. Native scrolling (touch, trackpad, keyboard),
 * arrow buttons on desktop. Four whole cards from 1024 px, three from 768 px,
 * one card plus a clear peek on phones. The list has vertical padding so a
 * hovered card's lift and its badges are never clipped.
 */
export function Rail({
  title,
  description,
  tone,
  children,
}: {
  title: string;
  description?: string;
  tone?: keyof typeof TONE;
  children: ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const scroll = (dir: 1 | -1) => {
    const ul = ref.current;
    if (!ul) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ul.scrollBy({ left: dir * ul.clientWidth, behavior: reduce ? "auto" : "smooth" });
  };
  const id = `rail-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "mt-6 sm:mt-10",
        tone && [
          TONE[tone],
          "-mx-[clamp(1rem,3vw,2rem)] rounded-[28px] px-[clamp(1rem,3vw,2rem)] py-4 sm:py-6",
        ],
      )}
    >
      <div className="mb-2 flex items-end justify-between gap-3">
        <div>
          <h2 id={id} className="text-section">
            {title}
          </h2>
          {description && (
            <p className="hidden text-sm text-muted-foreground sm:block">{description}</p>
          )}
        </div>
        <div className="hidden gap-1.5 md:flex">
          <Button
            size="icon"
            variant="outline"
            className="rounded-full bg-card"
            aria-label={`Scroll ${title} back`}
            onClick={() => scroll(-1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="rounded-full bg-card"
            aria-label={`Scroll ${title} forward`}
            onClick={() => scroll(1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <ul
        ref={ref}
        className="scroll-rail -mx-1 auto-cols-[78%] gap-[18px] px-1 pt-2 pb-3 sm:auto-cols-[calc((100%-18px)/2)] md:auto-cols-[calc((100%-36px)/3)] lg:auto-cols-[calc((100%-54px)/4)]"
      >
        {children}
      </ul>
    </section>
  );
}
