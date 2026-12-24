"use client";

import { Clock, CloudRain, Snowflake, Sun } from "lucide-react";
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
 * The time-of-day band on Home (redesign v3 §9): one large real dish and two
 * smaller ones, chosen by the server for the meal time (and weather when it
 * knows it) with the profile's rules applied. Add puts the dish in the cart;
 * "More like this" searches open places for it.
 */
export function TimeBand({
  data,
  onSearch,
}: {
  data: SuggestionsView | null;
  onSearch: (s: SuggestionView) => void;
}) {
  const { add, pending, dialog } = useAddToCart();
  const list = data?.suggestions.slice(0, 3) ?? [];
  const [first, ...rest] = list;
  if (!data || !first) return null;
  const Icon = data.weather ? ICON[data.weather.kind] : Clock;
  const more = (s: SuggestionView) => ({
    label: "More like this",
    testId: "suggestion",
    onClick: () => onSearch(s),
  });
  return (
    <section
      aria-labelledby="now-h"
      data-testid="suggestions"
      className="mt-8 rounded-[24px] bg-mustard p-4 text-mustard-ink sm:p-6"
    >
      <h2
        id="now-h"
        className="font-heading flex items-center gap-2 text-xl font-[700] sm:text-2xl"
      >
        <Icon className="size-5 shrink-0" aria-hidden />
        <span data-testid="suggestions-headline">{data.headline}</span>
      </h2>
      <div className="mt-4 grid items-start gap-3 md:grid-cols-[1.3fr_1fr]">
        <DishCard
          dish={toDish(first)}
          size="lg"
          kicker={first.label}
          reason={first.reason}
          adding={pending === first.top.dish_id}
          onAdd={(d, from) => void add(d, from)}
          ask={more(first)}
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
                  ask={more(s)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      {dialog}
    </section>
  );
}
