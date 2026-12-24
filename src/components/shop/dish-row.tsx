"use client";

import { Ban, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MenuView } from "../api";
import { QuantityStepper, VegMark } from "../app/bits";
import { allergenLabel, rupees } from "../app/format";
import { Photo } from "../app/photo";
import { dishImage } from "../app/pick-image";

export type MenuDish = MenuView["dishes"][number];

/** Diet/allergen reasons only. A closed restaurant blocks every dish, but that's shown once, above. */
export const profileReasons = (d: MenuDish) =>
  d.blocked_reasons.filter((b) => b.code !== "RESTAURANT_CLOSED");

function Spice({ level }: { level: number }) {
  if (level === 0) return <span className="text-xs text-muted-foreground">Not spicy</span>;
  return (
    <span
      className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"
      title={`Spice ${level} of 5`}
    >
      <Flame className="size-3" aria-hidden />
      <span className="num">{level}</span>
      <span className="sr-only">of 5 spice</span>
    </span>
  );
}

/** A dish the profile allows: price, minutes, allergens, why, and Add or a stepper. */
export function DishRow({
  d,
  quantity: q,
  open,
  busy,
  onAdd,
  onQuantity,
  variant,
}: {
  d: MenuDish;
  /** Tells same-named dishes apart ("Version 2 of 3 · Spicy"); see menu-groups.ts. */
  variant?: string;
  quantity: number;
  open: boolean;
  busy: boolean;
  /** Gets the photo element, so the add can fly it to the cart. */
  onAdd: (photo: HTMLElement | null) => void;
  onQuantity: (n: number) => void;
}) {
  // Allowed here means "fits the profile", so it always gets its photo (a closed
  // restaurant still shows its dishes; it just can't take them).
  const photo = dishImage({ name: d.name, allowed: true });
  return (
    <li
      data-testid="dish-row"
      data-dish={d.dish_id}
      className="flex flex-wrap items-start gap-3 rounded-[18px] bg-surface-2 p-3 transition-colors hover:bg-surface-3 sm:flex-nowrap sm:items-center sm:gap-4"
    >
      {photo ? (
        <Photo
          photo={photo}
          sizes="128px"
          className="dish-photo size-[92px] flex-none rounded-photo sm:h-[108px] sm:w-32"
        />
      ) : (
        // Every base dish has a photo (pnpm images:check); this is only a safe fallback.
        <span
          aria-hidden
          className="size-[92px] flex-none rounded-[13px] bg-muted sm:h-[108px] sm:w-32"
        />
      )}
      <div className="min-w-0 flex-[1_1_10rem]">
        <div className="flex items-start gap-2">
          <VegMark type={d.veg_type} className="mt-1" />
          <span className="leading-snug font-semibold">{d.name}</span>
        </div>
        {variant && (
          <p className="mt-0.5 text-xs font-[650] text-foreground/75" data-testid="dish-variant">
            {variant}
          </p>
        )}
        <p className="font-heading num mt-1 text-lg font-[700]">{rupees(d.price_rupees)}</p>
        <p className="num mt-0.5 text-sm text-muted-foreground">
          <Spice level={d.spice_level} /> · {d.eta_min} min
          {d.allergens && d.allergens.length > 0 ? (
            <> · contains {d.allergens.map(allergenLabel).join(", ")}</>
          ) : (
            // Never "allergen-free": the data may not tag everything (BRIEF §5).
            <> · No allergens listed</>
          )}
        </p>
        {d.why && (
          <p className="mt-1 text-xs text-muted-foreground" data-testid="dish-why">
            <span className="font-medium text-foreground/80">Why this dish:</span> {d.why}
          </p>
        )}
      </div>
      <div className="flex w-full flex-none justify-end sm:w-auto">
        {!open || !d.allowed ? (
          <span className="text-xs text-muted-foreground">Closed</span>
        ) : q > 0 ? (
          <QuantityStepper
            name={d.name}
            quantity={q}
            disabled={busy}
            onChange={(n) => onQuantity(n)}
          />
        ) : (
          <Button
            variant="outline"
            size="pill-sm"
            className="h-11 min-w-[84px] border-primary/60 text-primary hover:text-primary"
            disabled={busy}
            onClick={(e) =>
              onAdd(e.currentTarget.closest("li")?.querySelector(".dish-photo") ?? null)
            }
            aria-label={variant ? `Add ${d.name}, ${variant}` : `Add ${d.name}`}
          >
            Add
          </Button>
        )}
      </div>
    </li>
  );
}

/** A dish the profile blocks: name, price and the server's reasons. No photo, no button. */
export function BlockedDishRow({ d }: { d: MenuDish }) {
  return (
    <li
      data-testid="dish-row"
      data-dish={d.dish_id}
      className="flex items-start gap-3 rounded-[20px] border border-dashed px-4 py-4"
    >
      <VegMark type={d.veg_type} className="mt-1 opacity-70" />
      <div className="min-w-0 flex-1">
        <span className="text-muted-foreground">{d.name}</span>
        <span className="num ml-2 text-sm text-muted-foreground">{rupees(d.price_rupees)}</span>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {profileReasons(d).map((b, i) => (
            <li
              key={i}
              className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-xs text-destructive"
            >
              <Ban className="size-3" aria-hidden /> {b.message}
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}
