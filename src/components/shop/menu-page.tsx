"use client";

import { ArrowLeft, Clock, MapPin, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, ViewTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api, type CartView, type MenuView } from "../api";
import { ConfirmDialog, ErrorState, ListSkeleton, OpenBadge } from "../app/bits";
import { useSession } from "../app/session";
import { StartGroupButton } from "../group/start-group";
import { cuisineImage } from "../app/cuisine-image";
import { Photo, PhotoPlaceholder } from "../app/photo";
import { CartSummary } from "./cart-summary";
import { flyToCart } from "../app/fly-to-cart";
import { SteelPlates } from "../app/steel-plates";
import { TiffinMark } from "../app/tiffin-mark";
import { groupSameNames } from "./menu-groups";
import { rememberedShot } from "../app/shared-photo";
import { BlockedDishRow, DishRow, profileReasons, type MenuDish } from "./dish-row";

export function MenuPage({ restaurantId }: { restaurantId: string }) {
  const { cart, setCart } = useSession();
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MenuDish | null>(null);
  // The photo of the card that opened this menu (if any): the header shows the same
  // photo, and the card's photo morphs into it.
  const [shot] = useState(() => rememberedShot(restaurantId));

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

  async function add(d: MenuDish, replace = false, from: HTMLElement | null = null) {
    setPending(d.dish_id);
    const r = await api<CartView>("/api/cart", {
      method: "POST",
      body: { dish_id: d.dish_id, quantity: 1, ...(replace ? { replace_cart: true } : {}) },
    });
    setPending(null);
    if (r.ok) {
      setCart(r.data);
      setConflict(null);
      flyToCart(from);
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
        {shot && (
          // Same shell and photo spot as the loaded header, so the morph lands in place.
          <header className="relative isolate mt-3 grid items-center gap-4 overflow-hidden rounded-[28px] bg-mustard p-4 text-mustard-ink sm:p-7 md:grid-cols-[1fr_minmax(17.5rem,26rem)] md:gap-7">
            <SteelPlates className="-z-10" />
            <MenuBanner cuisine="" open shot={shot} />
            <div aria-hidden className="space-y-3">
              <div className="h-12 w-2/3 animate-pulse rounded-xl bg-card/70" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-card/70" />
            </div>
          </header>
        )}
        <ListSkeleton rows={8} />
      </div>
    );
  }

  const r = menu.restaurant;
  const { ordered: allowed, variant } = groupSameNames(
    menu.dishes.filter((d) => profileReasons(d).length === 0),
  );
  const blocked = menu.dishes.filter((d) => profileReasons(d).length > 0);
  const showCartBar = inThisCart && (cart?.item_count ?? 0) > 0;

  return (
    <div>
      <BackLink />
      <header className="relative isolate mt-3 grid items-center gap-4 overflow-hidden rounded-[28px] bg-mustard p-4 text-mustard-ink sm:p-7 md:grid-cols-[1fr_minmax(17.5rem,26rem)] md:gap-7">
        <SteelPlates className="-z-10" />
        <MenuBanner cuisine={r.cuisine} open={r.is_open} shot={shot} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-[clamp(2.375rem,1.6rem+3.2vw,4rem)] leading-none font-[750]">
              {r.name}
            </h1>
            <OpenBadge open={r.is_open} />
          </div>
          <p className="num mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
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
          <div className="mt-4 flex flex-wrap items-center gap-2" data-testid="menu-actions">
            {r.is_open && <StartGroupButton restaurantId={r.restaurant_id} />}
            <Button
              asChild
              size="pill-sm"
              variant="outline"
              className="h-11 border-current/30 bg-transparent text-current hover:bg-current/10 hover:text-current"
            >
              <Link href="/genie">
                <TiffinMark state="idle" decorative className="size-5" /> Ask Genie
              </Link>
            </Button>
          </div>
          {r.untrusted_description && (
            <figure className="mt-4 max-w-2xl border-l-[3px] border-saffron pl-3">
              <figcaption className="text-[11px] tracking-wide uppercase opacity-80">
                From the restaurant
              </figcaption>
              {/* Untrusted text: rendered as plain text, never as HTML or instructions. */}
              <blockquote className="mt-0.5 text-sm opacity-90">
                {r.untrusted_description}
              </blockquote>
            </figure>
          )}
          {!r.is_open && (
            <p className="mt-4 rounded-xl bg-card px-3 py-2 text-sm text-foreground" role="note">
              Closed right now (open {r.open_hours} IST). You can look at the menu, but it
              can&apos;t take orders until it opens.
            </p>
          )}
        </div>
      </header>

      <nav
        aria-label="Menu sections"
        className="sticky top-16 z-20 mt-4 border-y bg-background/95 backdrop-blur-sm"
      >
        <ul className="flex gap-1 overflow-x-auto py-2 text-sm">
          <li>
            <a
              href="#available-h"
              className="inline-flex h-8 items-center rounded-full px-3.5 font-medium hover:bg-muted"
            >
              Available for you
            </a>
          </li>
          {blocked.length > 0 && (
            <li>
              <a
                href="#blocked-h"
                className="inline-flex h-8 items-center rounded-full px-3.5 text-muted-foreground hover:bg-muted"
              >
                Not for your profile
              </a>
            </li>
          )}
        </ul>
      </nav>

      <section aria-labelledby="available-h" className="mt-6 scroll-mt-32">
        <h2 id="available-h" className="text-section">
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
          <ul className="mt-4 grid gap-3.5 lg:grid-cols-2" data-testid="menu-allowed">
            {allowed.map((d) => {
              const q = qtyOf(d.dish_id);
              return (
                <DishRow
                  key={d.dish_id}
                  d={d}
                  quantity={q}
                  open={r.is_open}
                  busy={pending === d.dish_id}
                  onAdd={(photo) => void add(d, false, photo)}
                  onQuantity={(n) => void setQty(d, n)}
                  variant={variant.get(d.dish_id)}
                />
              );
            })}
          </ul>
        )}
      </section>

      {blocked.length > 0 && (
        <section aria-labelledby="blocked-h" className="mt-10 scroll-mt-32">
          <h2 id="blocked-h" className="text-section">
            Not for your profile{" "}
            <span className="num text-base text-muted-foreground">({blocked.length})</span>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The server refuses these for your diet or allergies, here and in Genie.
          </p>
          <ul className="mt-4 grid gap-3.5 lg:grid-cols-2" data-testid="menu-blocked">
            {blocked.map((d) => (
              <BlockedDishRow key={d.dish_id} d={d} />
            ))}
          </ul>
        </section>
      )}

      {showCartBar && cart && <CartSummary cart={cart} />}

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

/**
 * One labelled photo (illustrative, see /credits): the photo of the card that
 * opened this menu, else the cuisine's. The caption says what it shows.
 */
function MenuBanner({
  cuisine,
  open,
  shot,
}: {
  cuisine: string;
  open: boolean;
  shot: ReturnType<typeof rememberedShot>;
}) {
  const photo = shot?.photo ?? cuisineImage(cuisine);
  const cls = cn("aspect-[16/10] w-full rounded-[20px]", !open && "grayscale-[60%]");
  const img = photo && (
    <Photo photo={photo} eager sizes="(min-width: 768px) 420px, 100vw" className={cls} />
  );
  return (
    <figure className="md:order-last">
      {photo && shot ? (
        <ViewTransition name={shot.name} share="morph" default="none">
          {img}
        </ViewTransition>
      ) : photo ? (
        img
      ) : (
        <PhotoPlaceholder cuisine={cuisine} className={cls} />
      )}
      <figcaption className="mt-1.5 text-xs opacity-80">
        {photo ? photo.alt : `${cuisine} (no photo)`}
      </figcaption>
    </figure>
  );
}
