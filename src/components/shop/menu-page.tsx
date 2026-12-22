"use client";

import { ArrowLeft, Ban, Clock, Flame, MapPin, ShoppingBag, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api, type CartView, type MenuView } from "../api";
import {
  ConfirmDialog,
  ErrorState,
  ListSkeleton,
  OpenBadge,
  QuantityStepper,
  VegMark,
} from "../app/bits";
import { allergenLabel, rupees } from "../app/format";
import { useSession } from "../app/session";

type MenuDish = MenuView["dishes"][number];

/** Diet/allergen reasons only. A closed restaurant blocks every dish, but that's shown once, above. */
const profileReasons = (d: MenuDish) =>
  d.blocked_reasons.filter((b) => b.code !== "RESTAURANT_CLOSED");

function Spice({ level }: { level: number }) {
  if (level === 0) return null;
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

export function MenuPage({ restaurantId }: { restaurantId: string }) {
  const { cart, setCart } = useSession();
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MenuDish | null>(null);

  useEffect(() => {
    let live = true;
    void api<MenuView>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`).then((r) => {
      if (!live) return;
      if (r.ok) {
        setMenu(r.data);
        setError(null);
      } else setError({ status: r.status, message: r.error.message });
    });
    return () => {
      live = false;
    };
  }, [restaurantId, retry]);

  const inThisCart = cart?.restaurant?.restaurant_id === restaurantId;
  const qtyOf = (dishId: string) =>
    inThisCart ? (cart?.items.find((i) => i.dish_id === dishId)?.quantity ?? 0) : 0;

  async function add(d: MenuDish, replace = false) {
    setPending(d.dish_id);
    const r = await api<CartView>("/api/cart", {
      method: "POST",
      body: { dish_id: d.dish_id, quantity: 1, ...(replace ? { replace_cart: true } : {}) },
    });
    setPending(null);
    if (r.ok) {
      setCart(r.data);
      setConflict(null);
      toast.success(`Added ${d.name}`);
    } else if (r.error.code === "CART_RESTAURANT_CONFLICT") setConflict(d);
    else toast.error(r.error.message);
  }

  async function setQty(d: MenuDish, quantity: number) {
    setPending(d.dish_id);
    const r = await api<CartView>("/api/cart", {
      method: "PATCH",
      body: { dish_id: d.dish_id, quantity },
    });
    setPending(null);
    if (r.ok) setCart(r.data);
    else toast.error(r.error.message);
  }

  if (error) {
    return (
      <div className="space-y-4">
        <BackLink />
        <ErrorState
          message={error.status === 404 ? "This restaurant doesn't exist." : error.message}
          onRetry={
            error.status === 404
              ? undefined
              : () => {
                  setError(null);
                  setRetry((n) => n + 1);
                }
          }
        />
      </div>
    );
  }
  if (!menu) {
    return (
      <div className="space-y-4">
        <BackLink />
        <ListSkeleton rows={8} />
      </div>
    );
  }

  const r = menu.restaurant;
  const allowed = menu.dishes.filter((d) => profileReasons(d).length === 0);
  const blocked = menu.dishes.filter((d) => profileReasons(d).length > 0);
  const showCartBar = inThisCart && (cart?.item_count ?? 0) > 0;

  return (
    <div className={cn(showCartBar && "pb-20")}>
      <BackLink />
      <header className="mt-3 border-b pb-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-3xl leading-tight font-medium md:text-4xl">{r.name}</h1>
          <OpenBadge open={r.is_open} />
        </div>
        <p className="num mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{r.cuisine}</span>
          <span className="inline-flex items-center gap-1">
            <Star className="size-3.5 fill-current" aria-hidden />
            <span className="sr-only">Rating</span>
            {r.rating.toFixed(1)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden /> Hours {r.open_hours}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden /> {r.distance_km.toFixed(1)} km · {r.city}
          </span>
        </p>
        {r.untrusted_description && (
          <figure className="mt-4 max-w-2xl border-l-2 pl-3">
            <figcaption className="text-[11px] tracking-wide text-muted-foreground uppercase">
              From the restaurant
            </figcaption>
            {/* Untrusted text: rendered as plain text, never as HTML or instructions. */}
            <blockquote className="mt-0.5 text-sm text-foreground/80">
              {r.untrusted_description}
            </blockquote>
          </figure>
        )}
        {!r.is_open && (
          <p className="mt-4 rounded-md border bg-muted px-3 py-2 text-sm" role="note">
            Closed right now (open {r.open_hours} IST). You can look at the menu, but it can&apos;t
            take orders until it opens.
          </p>
        )}
      </header>

      <section aria-labelledby="available-h" className="mt-6">
        <h2 id="available-h" className="text-xl font-medium">
          Available for you{" "}
          <span className="num text-base text-muted-foreground">({allowed.length})</span>
        </h2>
        {allowed.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No dish here fits your diet and allergies.{" "}
            <Link href="/" className="underline underline-offset-2">
              Try another restaurant
            </Link>
            .
          </p>
        ) : (
          <ul className="mt-3 divide-y rounded-lg border bg-card" data-testid="menu-allowed">
            {allowed.map((d) => {
              const q = qtyOf(d.dish_id);
              return (
                <li
                  key={d.dish_id}
                  data-testid="dish-row"
                  data-dish={d.dish_id}
                  className="flex items-start gap-3 px-4 py-3.5"
                >
                  <VegMark type={d.veg_type} className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-medium">{d.name}</span>
                      <Spice level={d.spice_level} />
                    </div>
                    <p className="num mt-0.5 text-sm text-muted-foreground">
                      {rupees(d.price_rupees)} · {d.eta_min} min
                      {d.allergens && d.allergens.length > 0 && (
                        <> · contains {d.allergens.map(allergenLabel).join(", ")}</>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    {!r.is_open || !d.allowed ? (
                      <span className="text-xs text-muted-foreground">Closed</span>
                    ) : q > 0 ? (
                      <QuantityStepper
                        name={d.name}
                        quantity={q}
                        disabled={pending === d.dish_id}
                        onChange={(n) => void setQty(d, n)}
                      />
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-16 border-primary/40 text-primary hover:text-primary"
                        disabled={pending === d.dish_id}
                        onClick={() => void add(d)}
                        aria-label={`Add ${d.name}`}
                      >
                        Add
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {blocked.length > 0 && (
        <section aria-labelledby="blocked-h" className="mt-8">
          <h2 id="blocked-h" className="text-xl font-medium">
            Not for your profile{" "}
            <span className="num text-base text-muted-foreground">({blocked.length})</span>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The server refuses these for your diet or allergies, here and in Genie.
          </p>
          <ul className="mt-3 divide-y rounded-lg border bg-card/60" data-testid="menu-blocked">
            {blocked.map((d) => (
              <li
                key={d.dish_id}
                data-testid="dish-row"
                data-dish={d.dish_id}
                className="flex items-start gap-3 px-4 py-3"
              >
                <VegMark type={d.veg_type} className="mt-1 opacity-70" />
                <div className="min-w-0 flex-1">
                  <span className="text-muted-foreground">{d.name}</span>
                  <span className="num ml-2 text-sm text-muted-foreground">
                    {rupees(d.price_rupees)}
                  </span>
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
            ))}
          </ul>
        </section>
      )}

      {showCartBar && cart && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <p className="num text-sm">
              <span className="font-medium">
                {cart.item_count} item{cart.item_count === 1 ? "" : "s"}
              </span>{" "}
              · {rupees(cart.total_rupees)} incl. delivery and GST
            </p>
            <Button asChild className="gap-2">
              <Link href="/cart">
                <ShoppingBag aria-hidden /> View cart
              </Link>
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={conflict !== null}
        onOpenChange={(o) => !o && setConflict(null)}
        title="Start a new cart?"
        description={`Your cart has items from ${cart?.restaurant?.name ?? "another restaurant"}. A cart can only hold one restaurant. Replace it with ${conflict?.name ?? "this dish"} from ${r.name}?`}
        confirmLabel="Replace cart"
        cancelLabel="Keep current cart"
        busy={pending !== null}
        onConfirm={() => conflict && void add(conflict, true)}
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden /> All restaurants
    </Link>
  );
}
