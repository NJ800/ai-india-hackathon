"use client";

import { Plus } from "lucide-react";
import { useRef } from "react";
import { cn } from "@/lib/utils";
import { rupees } from "../api";
import { VegMark } from "./bits";
import { Photo, PhotoPlaceholder } from "./photo";
import { dishImage } from "./pick-image";

export interface DishCardData {
  dish_id: string;
  name: string;
  price_rupees: number;
  veg_type?: string;
  restaurant_name: string;
  eta_min: number;
  cuisine?: string;
  /** Closed restaurants show the dish but can't take it. */
  open?: boolean;
}

/**
 * A real dish with its photo (or the designed fallback), restaurant, price and
 * time. `lg` is the one large dish of a group; `sm` is a compact row beside it.
 * Add goes straight to the cart (useAddToCart); `onAsk` hands the idea to Genie.
 */
export function DishCard({
  dish,
  size,
  kicker,
  reason,
  adding,
  onAdd,
  ask,
  eager = false,
}: {
  dish: DishCardData;
  size: "lg" | "sm";
  /** A short label above the name, e.g. the idea it came from ("Breakfast"). */
  kicker?: string;
  /** One specific reason this dish fits, from real data. */
  reason?: string;
  adding?: boolean;
  onAdd?: (dish: DishCardData, from: HTMLElement | null) => void;
  /** A secondary action, e.g. "Ask Genie" (fills the box, never sends). */
  ask?: { label: string; onClick: () => void; testId?: string };
  eager?: boolean;
}) {
  const photoRef = useRef<HTMLDivElement>(null);
  const photo = dishImage({ name: dish.name, allowed: true });
  const closed = dish.open === false;
  const meta = (
    <p className="num text-xs text-muted-foreground">
      {dish.restaurant_name} · {closed ? "Closed now" : `${dish.eta_min} min`}
    </p>
  );
  const add = onAdd && !closed && (
    <button
      type="button"
      onClick={() => onAdd(dish, photoRef.current)}
      disabled={adding}
      aria-label={`Add ${dish.name} from ${dish.restaurant_name}`}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1 rounded-[10px] bg-surface-3 px-3 text-sm font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60",
      )}
    >
      <Plus className="size-4" aria-hidden /> Add
    </button>
  );
  const askBtn = ask && (
    <button
      type="button"
      onClick={ask.onClick}
      data-testid={ask.testId}
      className="inline-flex h-11 items-center rounded-[10px] px-2 text-sm font-medium text-foreground underline decoration-input underline-offset-4 hover:decoration-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {ask.label}
    </button>
  );
  const image = photo ? (
    <Photo
      photo={photo}
      sizes={size === "lg" ? "(min-width: 860px) 420px, 92vw" : "80px"}
      eager={eager}
      alt=""
      className="size-full"
    />
  ) : (
    <PhotoPlaceholder
      cuisine={dish.cuisine ?? "All"}
      label={size === "lg" ? dish.name : undefined}
      className="size-full"
    />
  );

  if (size === "sm") {
    return (
      <article
        data-testid="dish-card"
        data-size="sm"
        className="flex items-center gap-3 rounded-photo bg-surface-2 p-2.5 pr-3"
      >
        <div
          ref={photoRef}
          className="size-16 shrink-0 overflow-hidden rounded-[10px] bg-surface-3 sm:size-[4.5rem]"
        >
          {image}
        </div>
        <div className="min-w-0 flex-1">
          {kicker && (
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {kicker}
            </p>
          )}
          <p className="flex items-center gap-1.5 text-sm leading-snug font-medium">
            {dish.veg_type && <VegMark type={dish.veg_type} />}
            <span className="line-clamp-2">{dish.name}</span>
          </p>
          {meta}
          {askBtn && <div className="-ml-2">{askBtn}</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="num font-heading text-base font-[700]">{rupees(dish.price_rupees)}</span>
          {add}
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid="dish-card"
      data-size="lg"
      className="flex flex-col overflow-hidden rounded-photo bg-surface-2"
    >
      <div ref={photoRef} className="relative aspect-[4/3] overflow-hidden bg-surface-3">
        {image}
        <span className="num absolute bottom-0 left-0 rounded-tr-[12px] bg-surface-2 px-3 pt-1.5 pb-1 font-heading text-xl font-[750]">
          {rupees(dish.price_rupees)}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4 pt-3">
        {kicker && (
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {kicker}
          </p>
        )}
        <h3 className="flex items-center gap-1.5 font-heading text-xl leading-tight font-[700]">
          {dish.veg_type && <VegMark type={dish.veg_type} />}
          {dish.name}
        </h3>
        {meta}
        {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {add}
          {askBtn}
        </div>
      </div>
    </article>
  );
}
