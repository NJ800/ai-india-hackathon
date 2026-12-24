"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSession } from "../app/session";
import { useEffect, useRef, useState } from "react";
import { popCartBadge } from "../app/fly-to-cart";
import { CartLines } from "../app/cart-lines";
import { PriceSummary } from "../app/price-summary";
import { Ticket } from "../app/ticket";

/** Live cart beside the chat. Same cart as the nav; refreshed after any cart tool. */
export function CartPanel({ bare = false }: { bare?: boolean } = {}) {
  const { cart, cartError } = useSession();
  // One soft flash when the cart changes under the user (Genie added something).
  const sig = cart ? `${cart.item_count}:${cart.total_rupees}` : "";
  const prev = useRef(sig);
  const [flash, setFlash] = useState(0);
  // Dishes that just arrived (not in the cart before this change): they fly in from the chat side.
  const ids = (cart?.items ?? []).map((i) => i.dish_id).join(",");
  const prevIds = useRef<string | null>(null);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (prev.current && sig && prev.current !== sig) {
      const before = new Set((prevIds.current ?? "").split(",").filter(Boolean));
      const fresh = new Set(ids.split(",").filter((id) => id && !before.has(id)));
      const t = setTimeout(() => {
        setFlash((n) => n + 1);
        setArrived(fresh);
        if (fresh.size > 0) popCartBadge();
      }, 0);
      prev.current = sig;
      prevIds.current = ids;
      return () => clearTimeout(t);
    }
    prev.current = sig;
    prevIds.current = ids;
  }, [sig, ids]);

  return (
    <section
      aria-labelledby="cart-h"
      key={flash}
      className={cn(flash > 0 && "cart-flash", "rounded-photo")}
      data-testid="cart-panel"
    >
      <h2 id="cart-h" className="sr-only">
        Cart
      </h2>
      {cartError && <p className="mt-2 text-sm text-destructive">Couldn&apos;t load the cart.</p>}
      {cart && cart.items.length === 0 && (
        <div
          className={cn("rounded-photo text-sm text-muted-foreground", !bare && "bg-surface-2 p-4")}
        >
          <p className="font-heading text-lg font-[700] text-foreground">Cart</p>
          <p className="mt-1">Empty. Your dishes appear here as Genie adds them.</p>
        </div>
      )}
      {cart && cart.items.length > 0 && (
        <Ticket
          as="div"
          variant="editable"
          title={cart.restaurant?.name ?? "Cart"}
          meta={cart.eta_min !== null ? `Arrives in about ${cart.eta_min} min` : undefined}
          footer={
            <>
              <PriceSummary price={cart} budget={cart.budget_rupees} totalTestId="cart-total" />
              {cart.warnings.map((w) => (
                <p
                  key={w.code}
                  className="mt-2 rounded-[10px] bg-warning-soft px-2.5 py-1.5 text-xs text-foreground"
                >
                  {w.message}
                </p>
              ))}
              <Button
                asChild
                className="mt-3 h-11 w-full rounded-[10px] bg-action text-action-ink hover:bg-action/90"
              >
                <Link href="/cart">Open checkout</Link>
              </Button>
            </>
          }
        >
          <CartLines cart={cart} arrived={arrived} />
        </Ticket>
      )}
    </section>
  );
}
