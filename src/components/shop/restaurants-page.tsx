"use client";

import { ChevronRight, Search, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { api, type SearchView } from "../api";
import { EmptyState, ErrorState, ListSkeleton, OpenBadge, PageHeader, VegMark } from "../app/bits";
import { rupees } from "../app/format";
import { useSession } from "../app/session";
import { selectClass } from "../profile-fields";

const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Seafood",
  "Healthy",
  "Desserts",
];

interface Filters {
  query: string;
  cuisine: string;
  max_price: string;
  max_eta_min: string;
  open_now: boolean;
}

const EMPTY: Filters = { query: "", cuisine: "", max_price: "", max_eta_min: "", open_now: false };

function searchUrl(f: Filters) {
  const p = new URLSearchParams({ limit: "50" });
  if (f.query.trim()) p.set("query", f.query.trim());
  if (f.cuisine) p.set("cuisine", f.cuisine);
  if (f.max_price) p.set("max_price", f.max_price);
  if (f.max_eta_min) p.set("max_eta_min", f.max_eta_min);
  if (f.open_now) p.set("open_now", "true");
  return `/api/restaurants?${p}`;
}

export function RestaurantsPage() {
  const { profile } = useSession();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [url, setUrl] = useState(searchUrl(EMPTY));
  const [data, setData] = useState<SearchView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Debounce typing; selects and checkboxes apply on the same short delay.
  useEffect(() => {
    const t = setTimeout(() => setUrl(searchUrl(filters)), 250);
    return () => clearTimeout(t);
  }, [filters]);

  useEffect(() => {
    let live = true;
    void api<SearchView>(url).then((r) => {
      if (!live) return;
      if (r.ok) {
        setData(r.data);
        setError(null);
      } else setError(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [url, retry]);

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) =>
    setFilters((f) => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY);
  const loading = !error && (data === null || url !== searchUrl(filters));

  return (
    <div>
      <PageHeader
        title={`Restaurants in ${profile.city}`}
        description="Only dishes that fit your diet and allergies are shown and can be ordered."
        action={
          <Button asChild variant="outline" className="gap-2">
            <Link href="/genie">
              <Sparkles aria-hidden className="text-primary" /> Ask Genie instead
            </Link>
          </Button>
        }
      />

      <form
        role="search"
        onSubmit={(e) => e.preventDefault()}
        className="mb-5 grid grid-cols-2 gap-2 rounded-lg border bg-card p-3 sm:gap-3 lg:grid-cols-[1fr_180px_130px_130px_auto]"
      >
        <div className="relative col-span-2 lg:col-span-1">
          <Label htmlFor="q" className="sr-only">
            Search restaurants or dishes
          </Label>
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id="q"
            type="search"
            placeholder="Restaurant or dish, e.g. dosa"
            className="h-9 pl-8"
            value={filters.query}
            onChange={(e) => set("query", e.target.value)}
            maxLength={100}
          />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <Label htmlFor="cuisine" className="sr-only">
            Cuisine
          </Label>
          <select
            id="cuisine"
            className={selectClass}
            value={filters.cuisine}
            onChange={(e) => set("cuisine", e.target.value)}
          >
            <option value="">All cuisines</option>
            {CUISINES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="max-price" className="sr-only">
            Max price per dish
          </Label>
          <select
            id="max-price"
            className={selectClass}
            value={filters.max_price}
            onChange={(e) => set("max_price", e.target.value)}
          >
            <option value="">Any price</option>
            {[150, 250, 400].map((p) => (
              <option key={p} value={p}>
                Dishes ≤ ₹{p}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="max-eta" className="sr-only">
            Max delivery time
          </Label>
          <select
            id="max-eta"
            className={selectClass}
            value={filters.max_eta_min}
            onChange={(e) => set("max_eta_min", e.target.value)}
          >
            <option value="">Any time</option>
            {[30, 45, 60].map((m) => (
              <option key={m} value={m}>
                ≤ {m} min
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 flex items-center gap-2 px-1 sm:col-span-1 lg:col-span-1">
          <Checkbox
            id="open-now"
            checked={filters.open_now}
            onCheckedChange={(c) => set("open_now", c === true)}
          />
          <Label htmlFor="open-now" className="font-normal whitespace-nowrap">
            Open now
          </Label>
        </div>
      </form>

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setError(null);
            setRetry((n) => n + 1);
          }}
        />
      ) : loading && !data ? (
        <ListSkeleton rows={6} />
      ) : data && data.restaurants.length === 0 ? (
        <EmptyState
          title="No restaurants match"
          action={
            filtered ? (
              <Button variant="outline" onClick={() => setFilters(EMPTY)}>
                Clear filters
              </Button>
            ) : undefined
          }
        >
          Nothing in {data.city} has a dish that fits these filters and your profile. Try fewer
          filters, or ask Genie.
        </EmptyState>
      ) : data ? (
        <>
          <p className="mb-2 text-xs text-muted-foreground" aria-live="polite">
            <span className="num">{data.total_matches}</span> restaurant
            {data.total_matches === 1 ? "" : "s"}
            {data.total_matches > data.restaurants.length &&
              ` · showing ${data.restaurants.length}`}
            {!filters.open_now && " · closed ones are listed last"}
          </p>
          <ul
            className={cn("divide-y rounded-lg border bg-card", loading && "opacity-60")}
            data-testid="restaurant-list"
          >
            {data.restaurants.map((r) => (
              <li key={r.restaurant_id}>
                <Link
                  href={`/restaurants/${r.restaurant_id}`}
                  data-testid="restaurant-row"
                  className={cn(
                    "group flex items-center gap-4 px-4 py-4 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none",
                    !r.is_open && "text-muted-foreground",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-base font-medium text-foreground">{r.name}</span>
                      <OpenBadge open={r.is_open} />
                    </div>
                    <p className="num mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                      <span>{r.cuisine}</span>
                      <span aria-hidden>·</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Star className="size-3.5 fill-current" aria-hidden />
                        <span className="sr-only">Rating</span>
                        {r.rating.toFixed(1)}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{r.eta_min} min</span>
                      <span aria-hidden>·</span>
                      <span>{r.distance_km.toFixed(1)} km</span>
                      {!r.is_open && (
                        <>
                          <span aria-hidden>·</span>
                          <span>Hours {r.open_hours}</span>
                        </>
                      )}
                    </p>
                    {r.matching_dishes.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                        {r.matching_dishes.map((d) => (
                          <li key={d.dish_id} className="inline-flex items-center gap-1.5">
                            <VegMark type={d.veg_type} />
                            <span className="text-foreground/90">{d.name}</span>
                            <span className="num text-muted-foreground">
                              {rupees(d.price_rupees)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
