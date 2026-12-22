"use client";

import { Clock, CloudRain, Snowflake, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { api, rupees } from "@/components/api";

/** GET /api/suggestions (server picks ideas by IST time + weather; profile rules applied). */
export interface SuggestionView {
  id: string;
  label: string;
  reason: string;
  dish_query?: string;
  cuisine?: string;
  restaurant_count: number;
  top: {
    restaurant_id: string;
    restaurant_name: string;
    dish_id: string;
    dish_name: string;
    price_rupees: number;
    eta_min: number;
  };
}

export interface SuggestionsView {
  meal_period: string;
  weather: { kind: "rainy" | "hot" | "cold" | "pleasant"; temp_c: number; summary: string } | null;
  headline: string;
  suggestions: SuggestionView[];
}

export function useSuggestions() {
  const [data, setData] = useState<SuggestionsView | null>(null);
  useEffect(() => {
    void api<SuggestionsView>("/api/suggestions").then((r) => {
      if (r.ok) setData(r.data);
    });
  }, []);
  return data;
}

const ICON = { rainy: CloudRain, hot: Sun, cold: Snowflake, pleasant: Sun } as const;

/** "Right now" headline + chips. Renders nothing until there is something orderable. */
export function SuggestionChips({
  data,
  onPick,
  className,
}: {
  data: SuggestionsView | null;
  onPick: (s: SuggestionView) => void;
  className?: string;
}) {
  if (!data || data.suggestions.length === 0) return null;
  const Icon = data.weather ? ICON[data.weather.kind] : Clock;
  return (
    <section aria-label="Suggestions for right now" className={className} data-testid="suggestions">
      <p className="mb-2 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Icon className="size-4 text-primary" aria-hidden />
        <span data-testid="suggestions-headline">{data.headline}</span>
      </p>
      <ul className="flex flex-wrap gap-2">
        {data.suggestions.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onPick(s)}
              data-testid="suggestion"
              title={`${s.reason}. e.g. ${s.top.dish_name} at ${s.top.restaurant_name}`}
              className="rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="font-medium">{s.label}</span>
              <span className="text-muted-foreground">
                {" "}
                · from {rupees(s.top.price_rupees)} · {s.top.eta_min} min
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
