"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api, type OrderSummary, type SearchView } from "../api";
import { istDateTime } from "../app/format";
import { TiffinMark } from "../app/tiffin-mark";
import { EmptyState, ErrorState } from "../app/bits";
import { SteelPlates } from "../app/steel-plates";
import { pickRowImages } from "../app/pick-image";
import { useSession } from "../app/session";
import { useSuggestions } from "../app/suggestions";
import { TimeBand } from "./time-band";
import { dishPhotos, type Photo as PhotoData, type PhotoDiet } from "@/lib/photos";
import { CuisineChips } from "./cuisine-chips";
import { CardSkeletons, RestaurantCard } from "./restaurant-card";
import { ReorderButton } from "./reorder";
import { Rail } from "./rail";

interface Filters {
  query: string;
  cuisine: string;
  max_price: string;
  max_eta_min: string;
  min_rating: string;
  open_now: boolean;
}

interface Usual {
  restaurant_id: string;
  restaurant_name: string;
  items: { name: string; quantity: number }[];
}

const EMPTY: Filters = {
  query: "",
  cuisine: "",
  max_price: "",
  max_eta_min: "",
  min_rating: "",
  open_now: false,
};
const CARD_SIZES =
  "(min-width: 1280px) 300px, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 90vw";
const RAIL_SIZES = "(min-width: 1024px) 300px, (min-width: 640px) 45vw, 78vw";
/** The hero plate: the thali, cropped by the hero's right edge. */
const HERO_PLATE = dishPhotos("Veg Thali")[0];

type Restaurant = SearchView["restaurants"][number];
const DIETS = new Set<string>(["veg", "egg", "nonveg"]);

/** Photos for one row of cards: no photo repeats inside the row, diet-safe (pick-image.ts). */
function rowPhotos(list: readonly Restaurant[]): (PhotoData | null)[] {
  return pickRowImages(
    list.map((r) => {
      const d = r.matching_dishes[0];
      return {
        restaurantId: r.restaurant_id,
        cuisine: r.cuisine,
        // Unknown diet → veg, the strictest: only veg photos fit.
        dish: d
          ? { name: d.name, veg_type: DIETS.has(d.veg_type) ? (d.veg_type as PhotoDiet) : "veg" }
          : null,
      };
    }),
  );
}

/** The grid picks per chunk of 4 (one desktop row), so neighbours never share a photo. */
function gridPhotos(list: readonly Restaurant[]): (PhotoData | null)[] {
  const out: (PhotoData | null)[] = [];
  for (let i = 0; i < list.length; i += 4) out.push(...rowPhotos(list.slice(i, i + 4)));
  return out;
}

/** Rail items rise in once, 40 ms apart (none under reduced motion, see globals.css). */
const rise = (i: number) => ({
  className: "card-rise card-cv",
  style: { animationDelay: `${Math.min(i, 5) * 40}ms` },
});

function searchUrl(f: Filters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ limit: "50", ...extra });
  if (f.query.trim()) p.set("query", f.query.trim());
  if (f.cuisine) p.set("cuisine", f.cuisine);
  if (f.max_price) p.set("max_price", f.max_price);
  if (f.max_eta_min) p.set("max_eta_min", f.max_eta_min);
  if (f.min_rating) p.set("min_rating", f.min_rating);
  if (f.open_now) p.set("open_now", "true");
  return `/api/restaurants?${p}`;
}

/** Native select styled as a pill. */
const pillSelect =
  "h-9 shrink-0 rounded-full border border-input bg-card pr-8 pl-3.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function RestaurantsPage() {
  const { profile } = useSession();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [url, setUrl] = useState(searchUrl(EMPTY));
  const [data, setData] = useState<SearchView | null>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null); // the request `data` answers
  const [cheap, setCheap] = useState<SearchView | null>(null);
  const [cheapDone, setCheapDone] = useState(false); // also true when that request failed
  const [usual, setUsual] = useState<Usual | null>(null);
  const [history, setHistory] = useState<OrderSummary[]>([]);
  const suggestions = useSuggestions();
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Debounce typing; selects and chips apply on the same short delay.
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
        setDataUrl(url);
        setError(null);
      } else setError(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [url, retry]);

  // Rails only: cheap dishes and "your usual" (the main list is the source of truth).
  useEffect(() => {
    void api<SearchView>(searchUrl(EMPTY, { max_price: "200", open_now: "true" })).then((r) => {
      if (r.ok) setCheap(r.data);
      setCheapDone(true);
    });
    void api<{ usual: Usual | null }>("/api/orders/usual").then((r) => {
      if (r.ok) setUsual(r.data.usual);
    });
    void api<{ orders: OrderSummary[] }>("/api/orders/history?limit=10").then((r) => {
      if (r.ok) setHistory(r.data.orders);
    });
  }, []);

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) =>
    setFilters((f) => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY);
  const loading = !error && dataUrl !== searchUrl(filters);

  // Carousels use open restaurants only, so each closed one appears once (in the grid).
  const open = useMemo(() => (data?.restaurants ?? []).filter((r) => r.is_open), [data]);
  const fastest = useMemo(
    () => [...open].sort((a, b) => a.eta_min - b.eta_min).slice(0, 10),
    [open],
  );
  const topRated = useMemo(
    () => [...open].sort((a, b) => b.rating - a.rating).slice(0, 10),
    [open],
  );
  const showRails = !filtered && data !== null && !error;
  const fastestPhotos = useMemo(() => rowPhotos(fastest), [fastest]);
  const topPhotos = useMemo(() => rowPhotos(topRated), [topRated]);
  const cheapList = useMemo(() => (cheap?.restaurants ?? []).slice(0, 10), [cheap]);
  const cheapPhotos = useMemo(() => rowPhotos(cheapList), [cheapList]);
  // Recent delivered orders, one per restaurant, not repeating the usual's restaurant.
  const again = useMemo(() => {
    const seen = new Set(usual ? [usual.restaurant_id] : []);
    return history
      .filter((o) => o.status === "DELIVERED")
      .filter((o) => !seen.has(o.restaurant.restaurant_id) && seen.add(o.restaurant.restaurant_id))
      .slice(0, 3);
  }, [history, usual]);
  const allPhotos = useMemo(() => gridPhotos(data?.restaurants ?? []), [data]);

  return (
    <div>
      {/* Hero: turmeric, kolam, the thali cropped by the edge (decoration only) */}
      <section className="relative isolate overflow-hidden rounded-[28px] bg-maroon text-maroon-ink">
        <SteelPlates onBand className="-z-10" />
        {HERO_PLATE && (
          <div
            aria-hidden
            className="absolute top-1/2 -right-16 -z-10 hidden aspect-square w-[clamp(18rem,36vw,31rem)] -translate-y-1/2 overflow-hidden rounded-full shadow-[0_30px_60px_-20px_rgb(74_29_22/0.55)] md:block"
          >
            {/* Desktop only: phones (the wrapper is hidden) never download it, desktops get
                it early. A transparent pixel is the <img> fallback below 768 px. */}
            <picture>
              <source
                media="(min-width: 768px)"
                srcSet={`${HERO_PLATE.srcSmall} 640w, ${HERO_PLATE.src} 1200w`}
                sizes="500px"
              />
              <img
                src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
                alt=""
                width={HERO_PLATE.width}
                height={HERO_PLATE.height}
                fetchPriority="high"
                decoding="async"
                className="size-full bg-cover bg-center object-cover"
                style={{ backgroundImage: `url(${HERO_PLATE.blur})` }}
              />
            </picture>
          </div>
        )}
        <div className="flex min-h-[clamp(14rem,30vw,23.75rem)] flex-col justify-center gap-3 px-[clamp(1.25rem,4vw,3.5rem)] py-[clamp(1rem,4vw,3rem)] sm:gap-4 md:max-w-[62%] md:gap-5">
          <div>
            <p className="hidden text-sm font-semibold sm:block">
              Twiggy · delivery in about 30–60 min
            </p>
            <h1 className="text-display sm:mt-2">What are you craving in {profile.city}?</h1>
          </div>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setUrl(searchUrl(filters));
            }}
            className="flex w-full max-w-xl items-center gap-1.5 rounded-full bg-card p-1.5 pl-4 text-foreground shadow-[0_10px_30px_-14px_rgb(74_29_22/0.5)]"
          >
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <label htmlFor="q" className="sr-only">
              Search restaurants or dishes
            </label>
            <input
              id="q"
              type="search"
              placeholder="Dosa, biryani, a restaurant…"
              className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              value={filters.query}
              onChange={(e) => set("query", e.target.value)}
              maxLength={100}
              autoComplete="off"
            />
            <Button
              type="submit"
              size="pill"
              className="bg-action text-action-ink hover:bg-action/90"
            >
              Search
            </Button>
          </form>
          <div>
            <Button
              asChild
              size="pill-sm"
              variant="outline"
              className="h-11 border-maroon-ink/40 bg-transparent text-maroon-ink hover:bg-maroon-ink/10 hover:text-maroon-ink"
            >
              <Link href="/genie">
                <TiffinMark state="idle" decorative className="size-5" /> Not sure? Ask Genie
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Cuisines: one row of chips (also the cuisine filter) */}
      <CuisineChips value={filters.cuisine} onChange={(c) => set("cuisine", c)} />

      {/* Filter pills */}
      <div
        className="-mx-1 mt-3 flex items-center gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] sm:flex-wrap"
        role="group"
        aria-label="Filters"
      >
        <label htmlFor="max-price" className="sr-only">
          Max price per dish
        </label>
        <select
          id="max-price"
          className={pillSelect}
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
        <label htmlFor="max-eta" className="sr-only">
          Max delivery time
        </label>
        <select
          id="max-eta"
          className={pillSelect}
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
        <label htmlFor="min-rating" className="sr-only">
          Minimum rating
        </label>
        <select
          id="min-rating"
          className={pillSelect}
          value={filters.min_rating}
          onChange={(e) => set("min_rating", e.target.value)}
        >
          <option value="">Any rating</option>
          {["4.0", "4.5"].map((r) => (
            <option key={r} value={r}>
              Rated {r}+
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="pill-sm"
          variant={filters.open_now ? "default" : "outline"}
          className="h-9"
          aria-pressed={filters.open_now}
          onClick={() => set("open_now", !filters.open_now)}
        >
          Open now
        </Button>
        {filtered && (
          <Button
            type="button"
            size="pill-sm"
            variant="ghost"
            className="h-9"
            onClick={() => setFilters(EMPTY)}
          >
            <X aria-hidden /> Clear all
          </Button>
        )}
      </div>

      {/* Rails (only when browsing, like a store front) */}
      {showRails && (
        <>
          {(usual || again.length > 0) && (
            <section aria-labelledby="again-h" className="mt-8" data-testid="order-again">
              <h2 id="again-h" className="font-heading mb-3 text-xl font-[700] sm:text-2xl">
                Order again
              </h2>
              <ul className="scroll-rail flex gap-3 overflow-x-auto pb-1">
                {usual && (
                  <li className="flex w-[min(20rem,80vw)] shrink-0 flex-col gap-3 rounded-photo bg-surface-2 p-4">
                    <div className="min-w-0">
                      <p className="text-xs font-[650] tracking-wide text-muted-foreground uppercase">
                        Your usual
                      </p>
                      <Link
                        href={`/restaurants/${usual.restaurant_id}`}
                        className="mt-0.5 block font-medium underline-offset-2 hover:underline"
                      >
                        {usual.restaurant_name}
                      </Link>
                      <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                        {usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                      </p>
                    </div>
                    <ReorderButton
                      target={{ usual: true }}
                      label="Reorder usual"
                      variant="default"
                      className="mt-auto h-11 self-start"
                    />
                  </li>
                )}
                {again.map((o) => (
                  <li
                    key={o.order_id}
                    className="flex w-[min(20rem,80vw)] shrink-0 flex-col gap-3 rounded-photo bg-surface-2 p-4"
                  >
                    <div className="min-w-0">
                      <p className="num text-xs text-muted-foreground">
                        {istDateTime(o.placed_at)}
                      </p>
                      <Link
                        href={`/restaurants/${o.restaurant.restaurant_id}`}
                        className="mt-0.5 block font-medium underline-offset-2 hover:underline"
                      >
                        {o.restaurant.name}
                      </Link>
                      <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                        {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                      </p>
                    </div>
                    <ReorderButton
                      target={{ order_id: o.order_id }}
                      className="mt-auto h-11 self-start"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {fastest.length > 2 && (
            <Rail
              tone="mint"
              title="Fastest near you"
              description="Open now, quickest delivery first"
            >
              {fastest.map((r, i) => (
                <li key={r.restaurant_id} {...rise(i)}>
                  <RestaurantCard
                    r={r}
                    photo={fastestPhotos[i] ?? null}
                    list="fastest"
                    sizes={RAIL_SIZES}
                  />
                </li>
              ))}
            </Rail>
          )}
          <TimeBand
            data={suggestions}
            onSearch={(s) =>
              setFilters({
                ...EMPTY,
                query: s.dish_query ?? "",
                cuisine: s.cuisine ?? "",
                open_now: true,
              })
            }
          />
          {topRated.length > 2 && (
            <Rail title="Top rated">
              {topRated.map((r, i) => (
                <li key={r.restaurant_id} {...rise(i)}>
                  <RestaurantCard
                    r={r}
                    photo={topPhotos[i] ?? null}
                    list="top"
                    sizes={RAIL_SIZES}
                  />
                </li>
              ))}
            </Rail>
          )}
          {cheapList.length > 2 && (
            <Rail tone="turmeric" title="Dishes under ₹200" description="Before delivery and GST">
              {cheapList.map((r, i) => (
                <li key={r.restaurant_id} {...rise(i)}>
                  <RestaurantCard
                    r={r}
                    photo={cheapPhotos[i] ?? null}
                    list="cheap"
                    sizes={RAIL_SIZES}
                  />
                </li>
              ))}
            </Rail>
          )}
          {!cheapDone && <RailSkeleton tone="turmeric" title="Dishes under ₹200" />}
        </>
      )}
      {/* First load: hold the carousels' space so the grid below doesn't jump (CLS). */}
      {!filtered && !error && data === null && (
        <>
          <RailSkeleton tone="mint" title="Fastest near you" />
          <RailSkeleton title="Top rated" />
        </>
      )}

      {/* All restaurants */}
      <section aria-labelledby="all-h" className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <h2 id="all-h" className="text-section">
            {filtered ? "Results" : "All restaurants"}
          </h2>
          {data && !error && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              <span className="num">{data.total_matches}</span> restaurant
              {data.total_matches === 1 ? "" : "s"}
              {!filters.open_now && " · closed ones last"} · only dishes that fit your profile
            </p>
          )}
        </div>
        {error ? (
          <ErrorState
            message={error}
            onRetry={() => {
              setError(null);
              setRetry((n) => n + 1);
            }}
          />
        ) : loading && !data ? (
          <CardSkeletons />
        ) : data && data.restaurants.length === 0 ? (
          <EmptyState
            title="No restaurants match"
            action={
              filtered ? (
                <Button variant="outline" size="pill" onClick={() => setFilters(EMPTY)}>
                  Clear filters
                </Button>
              ) : undefined
            }
          >
            Nothing in {data.city} has a dish that fits these filters and your profile. Try fewer
            filters, or ask Genie.
          </EmptyState>
        ) : data ? (
          <ul
            className={cn(
              "grid grid-cols-1 gap-x-[18px] gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
              loading && "opacity-60",
            )}
            data-testid="restaurant-list"
            aria-busy={loading}
          >
            {data.restaurants.map((r, i) => (
              <li key={r.restaurant_id} className="card-cv">
                <RestaurantCard
                  r={r}
                  photo={allPhotos[i] ?? null}
                  list="all"
                  sizes={CARD_SIZES}
                  eager={!showRails && i < 2}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

/** A placeholder carousel with the real one's size. Hidden from assistive tech. */
function RailSkeleton({ title, tone }: { title: string; tone?: "mint" | "turmeric" }) {
  return (
    <div aria-hidden inert>
      <Rail title={title} tone={tone}>
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i}>
            <div className="aspect-[4/3] animate-pulse rounded-[20px] bg-muted" />
            <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-muted" />
          </li>
        ))}
      </Rail>
    </div>
  );
}
