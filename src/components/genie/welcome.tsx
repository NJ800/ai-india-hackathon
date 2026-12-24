"use client";

import { Clock, CloudRain, Snowflake, Sun } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAddToCart } from "../app/add-to-cart";
import { DishCard, type DishCardData } from "../app/dish-card";
import type { SuggestionView, SuggestionsView } from "../app/suggestions";

const ICON = { rainy: CloudRain, hot: Sun, cold: Snowflake, pleasant: Sun } as const;

const toDish = (s: SuggestionView): DishCardData => ({
  dish_id: s.top.dish_id,
  name: s.top.dish_name,
  price_rupees: s.top.price_rupees,
  restaurant_name: s.top.restaurant_name,
  eta_min: s.top.eta_min,
  cuisine: s.cuisine,
});

/**
 * Genie's welcome (redesign v3 §7.4): one large real dish and up to three
 * smaller ones, picked by the server for the time of day and weather with the
 * profile's diet, allergens and budget applied (GET /api/suggestions). Add puts
 * a dish in the cart directly; "Ask Genie" fills the box and the person sends.
 */
export function GenieWelcome({
  data,
  city,
  onFill,
}: {
  data: SuggestionsView | null;
  city: string;
  onFill: (text: string) => void;
}) {
  const { add, pending, dialog } = useAddToCart();
  const list = data?.suggestions.slice(0, 4) ?? [];
  const [first, ...rest] = list;
  const Icon = data?.weather ? ICON[data.weather.kind] : Clock;
  const ask = (s: SuggestionView, testId?: string) => ({
    label: "Ask Genie",
    testId,
    onClick: () => onFill(`Suggest ${s.label.toLowerCase()} I can order right now`),
  });

  return (
    <div className="space-y-4">
      <p className="font-heading text-[28px] leading-9 font-[700] text-balance text-foreground sm:text-[34px] sm:leading-10">
        What are you craving, {city}?
      </p>
      {data === null ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading ideas"
          className="grid gap-3 md:grid-cols-[1.25fr_1fr]"
        >
          <Skeleton className="aspect-[4/3] rounded-photo bg-surface-3" />
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[5.5rem] rounded-photo bg-surface-3" />
            ))}
          </div>
        </div>
      ) : first ? (
        <section aria-label="Ideas for right now" data-testid="suggestions">
          <p className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Icon className="size-4" aria-hidden />
            <span data-testid="suggestions-headline">{data.headline}</span>
          </p>
          <div className="grid items-start gap-3 md:grid-cols-[1.25fr_1fr]">
            <DishCard
              dish={toDish(first)}
              size="lg"
              kicker={first.label}
              reason={first.reason}
              eager
              adding={pending === first.top.dish_id}
              onAdd={(d, from) => void add(d, from)}
              ask={ask(first, "suggestion")}
            />
            {rest.length > 0 && (
              <ul className="space-y-3">
                {rest.map((s) => (
                  <li key={s.id}>
                    <DishCard
                      dish={toDish(s)}
                      size="sm"
                      kicker={s.label}
                      adding={pending === s.top.dish_id}
                      onAdd={(d, from) => void add(d, from)}
                      ask={ask(s, "suggestion")}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}
      {dialog}
    </div>
  );
}
