"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { dishPhotos } from "@/lib/photos";
import { api, type OrderSummary } from "../api";
import { useAddToCart } from "../app/add-to-cart";
import { DishCard } from "../app/dish-card";
import { istDateTime, rupees } from "../app/format";
import { Photo } from "../app/photo";
import { useSuggestions } from "../app/suggestions";
import { ReorderButton } from "./reorder";

/**
 * The empty cart (redesign v3 §10): one strong photo, then a fast way back to
 * food: the person's last delivered orders to reorder, and quick picks the
 * server chose for the time of day with the profile applied. Both are real.
 */
export function EmptyCart() {
  const [past, setPast] = useState<OrderSummary[] | null>(null);
  const ideas = useSuggestions();
  const { add, pending, dialog } = useAddToCart();
  useEffect(() => {
    let live = true;
    void api<{ orders: OrderSummary[] }>("/api/orders/history?limit=10").then((r) => {
      if (live)
        setPast(r.ok ? r.data.orders.filter((o) => o.status === "DELIVERED").slice(0, 3) : []);
    });
    return () => {
      live = false;
    };
  }, []);
  const hero = dishPhotos("Masala Dosa")[0] ?? dishPhotos("Veg Thali")[0];
  const picks = ideas?.suggestions.slice(0, 3) ?? [];

  return (
    <div className="space-y-8">
      <section
        data-testid="empty-state"
        className="grid overflow-hidden rounded-photo bg-surface-2 sm:grid-cols-[minmax(0,2fr)_3fr]"
      >
        {hero && (
          <Photo
            photo={hero}
            sizes="(min-width: 640px) 40vw, 100vw"
            eager
            alt=""
            className="aspect-[16/10] size-full object-cover sm:aspect-auto"
          />
        )}
        <div className="p-6 sm:p-8">
          <h2 className="font-heading text-2xl font-[700] text-balance">Your cart is empty</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Add dishes from a restaurant&apos;s menu, or let Genie find something for you.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild size="pill" className="h-11">
              <Link href="/">Browse restaurants</Link>
            </Button>
            <Button asChild size="pill" variant="outline" className="h-11">
              <Link href="/genie">Ask Genie</Link>
            </Button>
          </div>
        </div>
      </section>

      {past && past.length > 0 && (
        <section aria-labelledby="again-h" data-testid="order-again">
          <h2 id="again-h" className="font-heading mb-3 text-xl font-[700]">
            Order again
          </h2>
          <ul className="grid gap-3 md:grid-cols-3">
            {past.map((o) => (
              <li key={o.order_id} className="flex flex-col gap-3 rounded-photo bg-surface-2 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{o.restaurant.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                    {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                  </p>
                  <p className="num mt-1 text-xs text-muted-foreground">
                    {istDateTime(o.placed_at)} · {rupees(o.total_rupees)}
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

      {picks.length > 0 && (
        <section aria-labelledby="picks-h" data-testid="quick-picks">
          <h2 id="picks-h" className="font-heading text-xl font-[700]">
            Quick picks
          </h2>
          <p className="mt-0.5 mb-3 text-sm text-muted-foreground">{ideas?.headline}</p>
          <ul className="grid gap-3 md:grid-cols-3">
            {picks.map((s) => (
              <li key={s.id}>
                <DishCard
                  dish={{
                    dish_id: s.top.dish_id,
                    name: s.top.dish_name,
                    price_rupees: s.top.price_rupees,
                    restaurant_name: s.top.restaurant_name,
                    eta_min: s.top.eta_min,
                    cuisine: s.cuisine,
                  }}
                  size="sm"
                  kicker={s.label}
                  adding={pending === s.top.dish_id}
                  onAdd={(d, from) => void add(d, from)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {dialog}
    </div>
  );
}
