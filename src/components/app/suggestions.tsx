"use client";

import { useEffect, useState } from "react";
import { api } from "@/components/api";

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
