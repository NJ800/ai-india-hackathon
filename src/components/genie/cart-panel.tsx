"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rupees } from "../api";
import { useSession } from "../app/session";

/** Live cart beside the chat. Same cart as the nav; refreshed after any cart tool. */
export function CartPanel({ bare = false }: { bare?: boolean } = {}) {
  const { cart, cartError } = useSession();

  return (
    <section
      aria-labelledby="cart-h"
      className={cn(!bare && "rounded-xl border bg-card p-4")}
      data-testid="cart-panel"
    >
      <h2 id="cart-h" className={cn("text-lg font-medium", bare && "sr-only")}>
        Cart
      </h2>
      {cartError && <p className="mt-2 text-sm text-destructive">Couldn&apos;t load the cart.</p>}
      {cart && cart.items.length === 0 && (
        <p className="mt-1 text-sm text-muted-foreground">Empty. Ask Genie for something to eat.</p>
      )}
      {cart && cart.items.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">{cart.restaurant?.name}</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex justify-between gap-3">
                <span>
                  {i.quantity}× {i.name}
                </span>
                <span className="num">{rupees(i.line_total_rupees)}</span>
              </li>
            ))}
          </ul>
          <dl className="num mt-3 space-y-1 border-t pt-3 text-xs text-muted-foreground">
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd>{rupees(cart.delivery_fee_rupees)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>GST 5%</dt>
              <dd>{rupees(cart.taxes_rupees)}</dd>
            </div>
            <div className="flex justify-between text-sm font-semibold text-foreground">
              <dt>Total</dt>
              <dd data-testid="cart-total">{rupees(cart.total_rupees)}</dd>
            </div>
            {cart.eta_min !== null && (
              <div className="flex justify-between">
                <dt>ETA</dt>
                <dd>{cart.eta_min} min</dd>
              </div>
            )}
          </dl>
          {cart.warnings.map((w) => (
            <p
              key={w.code}
              className="mt-2 rounded-md border border-warning/30 bg-warning-soft px-2.5 py-1.5 text-xs text-foreground"
            >
              {w.message}
            </p>
          ))}
          <Button asChild variant="outline" size="sm" className="mt-3 w-full">
            <Link href="/cart">Open checkout</Link>
          </Button>
        </>
      )}
    </section>
  );
}
