"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** A titled horizontal carousel. Native scrolling (touch, trackpad, keyboard); arrow buttons on desktop. */
export function Rail({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const scroll = (dir: 1 | -1) =>
    ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.9, behavior: "smooth" });
  const id = `rail-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id={id} className="text-fluid-h2 font-medium">
            {title}
          </h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        <div className="hidden gap-1.5 md:flex">
          <Button
            size="icon"
            variant="outline"
            className="rounded-full"
            aria-label={`Scroll ${title} back`}
            onClick={() => scroll(-1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="rounded-full"
            aria-label={`Scroll ${title} forward`}
            onClick={() => scroll(1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <ul
        ref={ref}
        className="scroll-rail -mx-1 auto-cols-[clamp(15rem,27vw,19rem)] gap-5 px-1 pb-2"
      >
        {children}
      </ul>
    </section>
  );
}
