"use client";

import { Ban, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MenuView } from "../api";
import { QuantityStepper, VegMark } from "../app/bits";
import { allergenLabel, rupees } from "../app/format";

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
}: {
  d: MenuDish;
  quantity: number;
  open: boolean;
  busy: boolean;
  onAdd: () => void;
  onQuantity: (n: number) => void;
}) {
  return (
    <li
      data-testid="dish-row"
      data-dish={d.dish_id}
      className="flex items-start gap-3 rounded-xl border bg-card px-4 py-4 transition-colors hover:border-foreground/20"
    >
      <VegMark type={d.veg_type} className="mt-1" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="font-medium">{d.name}</span>
          <Spice level={d.spice_level} />
        </div>
        <p className="num mt-0.5 text-sm text-muted-foreground">
          {rupees(d.price_rupees)} · {d.eta_min} min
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
      <div className="shrink-0 pt-0.5">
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
            className="w-16 border-primary/40 text-primary hover:text-primary"
            disabled={busy}
            onClick={() => onAdd()}
            aria-label={`Add ${d.name}`}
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
      className="flex items-start gap-3 rounded-xl border border-dashed bg-card/60 px-4 py-3.5"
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
