"use client";

import { Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { SearchView } from "../api";
import { OpenBadge, VegMark } from "../app/bits";
import { cuisineImage } from "../app/cuisine-image";
import { rupees } from "../app/format";

type Restaurant = SearchView["restaurants"][number];

/** Photo for a cuisine, or a neutral tile with the cuisine name when there is no photo. */
export function CuisinePhoto({
  cuisine,
  sizes,
  eager,
  className,
}: {
  cuisine: string;
  sizes: string;
  eager?: boolean;
  className?: string;
}) {
  const img = cuisineImage(cuisine);
  return (
    <div className={cn("relative overflow-hidden bg-muted", className)}>
      {img ? (
        <Image
          src={img.src}
          alt={img.alt}
          fill
          sizes={sizes}
          loading={eager ? "eager" : "lazy"}
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full items-center justify-center font-heading text-lg text-muted-foreground">
          {cuisine}
        </div>
      )}
    </div>
  );
}

/** Image card for one restaurant. The whole card is one link. */
export function RestaurantCard({
  r,
  sizes,
  eager,
}: {
  r: Restaurant;
  sizes: string;
  eager?: boolean;
}) {
  const dish = r.matching_dishes[0];
  return (
    <Link
      href={`/restaurants/${r.restaurant_id}`}
      data-testid="restaurant-row"
      className="group block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div className="relative">
        <CuisinePhoto
          cuisine={r.cuisine}
          sizes={sizes}
          eager={eager}
          className={cn("aspect-[16/10] rounded-xl", !r.is_open && "grayscale-[60%]")}
        />
        {!r.is_open && (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-background/55">
            <span className="rounded-full bg-card px-3 py-1 text-xs font-medium">
              Closed · hours {r.open_hours}
            </span>
          </div>
        )}
        <span className="num absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-card/95 px-2 py-0.5 text-xs font-medium">
          <Star className="size-3 fill-current text-primary" aria-hidden />
          <span className="sr-only">Rating</span>
          {r.rating.toFixed(1)}
        </span>
      </div>
      <div className="mt-2.5 space-y-0.5 px-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium">{r.name}</span>
          <OpenBadge open={r.is_open} />
        </div>
        <p className="num truncate text-sm text-muted-foreground">
          {r.cuisine} · {r.eta_min} min · {r.distance_km.toFixed(1)} km
        </p>
        {dish && (
          <p className="flex items-center gap-1.5 truncate text-sm">
            <VegMark type={dish.veg_type} />
            <span className="truncate">{dish.name}</span>
            <span className="num shrink-0 text-muted-foreground">{rupees(dish.price_rupees)}</span>
          </p>
        )}
      </div>
    </Link>
  );
}

export function CardSkeletons({ count = 8 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading restaurants"
      className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <div className="aspect-[16/10] animate-pulse rounded-xl bg-muted" />
          <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
