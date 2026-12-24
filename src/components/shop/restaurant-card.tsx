"use client";

import { Star } from "lucide-react";
import Link from "next/link";
import { ViewTransition } from "react";
import type { Photo as PhotoData } from "@/lib/photos";
import { cn } from "@/lib/utils";
import type { SearchView } from "../api";
import { OpenBadge, VegMark } from "../app/bits";
import { rupees } from "../app/format";
import { Photo, PhotoPlaceholder } from "../app/photo";
import { rememberShot, shotName } from "../app/shared-photo";

type Restaurant = SearchView["restaurants"][number];

const frost =
  "absolute flex items-center gap-1.5 rounded-full bg-card/90 px-2.5 py-1 text-[13px] font-semibold text-foreground backdrop-blur-md backdrop-saturate-150";

/**
 * Design v2 card: a 4:3 photo of the featured dish (picked per row, see
 * pick-image.ts), the rating and the dish with its price on frosted chips,
 * the name and minutes below. The whole card is one link.
 */
export function RestaurantCard({
  r,
  photo,
  sizes,
  eager,
  list,
}: {
  r: Restaurant;
  photo: PhotoData | null;
  sizes: string;
  eager?: boolean;
  /** Which rail or grid the card is in: makes its transition name unique on the page. */
  list: string;
}) {
  const dish = r.matching_dishes[0];
  const name = shotName(list, r.restaurant_id);
  return (
    <Link
      href={`/restaurants/${r.restaurant_id}`}
      data-testid="restaurant-row"
      onClick={() => photo && rememberShot(r.restaurant_id, photo, name)}
      className="group block rounded-[20px] outline-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div className="card-photo relative aspect-[4/3] overflow-hidden rounded-[20px] bg-muted">
        {photo ? (
          <ViewTransition name={name} share="morph" default="none">
            <Photo
              photo={photo}
              sizes={sizes}
              eager={eager}
              className={cn("card-photo-img size-full", !r.is_open && "grayscale-[60%]")}
            />
          </ViewTransition>
        ) : (
          <PhotoPlaceholder cuisine={r.cuisine} className="size-full" />
        )}
        <span className={cn(frost, "num top-2.5 right-2.5")}>
          <Star className="size-3.5 fill-current" aria-hidden />
          <span className="sr-only">Rating</span>
          {r.rating.toFixed(1)}
        </span>
        {dish && (
          <span className={cn(frost, "bottom-2.5 left-2.5 max-w-[calc(100%-1.25rem)]")}>
            <VegMark type={dish.veg_type} className="bg-card" />
            <span className="truncate">{dish.name}</span>
            <span className="num shrink-0">{rupees(dish.price_rupees)}</span>
          </span>
        )}
        {!r.is_open && (
          <span className="absolute top-2.5 left-2.5">
            <OpenBadge open={false} />
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-2 px-0.5 text-base font-semibold">
        <span className="truncate">{r.name}</span>
        <span className="num shrink-0">{r.eta_min} min</span>
      </div>
      <p className="num truncate px-0.5 text-sm text-muted-foreground">
        {r.cuisine} · {r.distance_km.toFixed(1)} km
        {!r.is_open && ` · hours ${r.open_hours}`}
      </p>
    </Link>
  );
}

export function CardSkeletons({ count = 8 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading restaurants"
      className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <div className="aspect-[4/3] animate-pulse rounded-[20px] bg-muted" />
          <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
