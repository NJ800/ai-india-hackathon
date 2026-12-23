"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rupees } from "../api";
import { useSession } from "../app/session";
import { useEffect, useRef, useState } from "react";
import { VegMark } from "../app/bits";
import { popCartBadge } from "../app/fly-to-cart";
import { Photo } from "../app/photo";
import { dishImage } from "../app/pick-image";

/** "₹383.40 left of your ₹500 budget"; over budget: full, amber, by how much (BRIEF §5). */
export function BudgetBar({ total, budget }: { total: number; budget: number }) {
  if (!budget) return null;
  const over = total > budget;
  const share = Math.min(1, total / budget);
  const diff = Math.round(Math.abs(budget - total) * 100) / 100;
  return (
    <div className="mt-3" data-testid="budget-bar">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={Math.min(total, budget)}
        aria-label="Budget used"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            over ? "bg-warning" : "bg-success",
          )}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <p className={cn("num mt-1 text-xs", over ? "text-warning" : "text-muted-foreground")}>
        {over
          ? `${rupees(diff)} over your ${rupees(budget)} budget`
          : `${rupees(diff)} left of your ${rupees(budget)} budget`}
      </p>
    </div>
  );
}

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
      className={cn(!bare && "rounded-xl border bg-card p-4", flash > 0 && "cart-flash")}
      data-testid="cart-panel"
    >
      <h2 id="cart-h" className={cn("text-lg font-medium", bare && "sr-only")}>
        Cart
      </h2>
      {cartError && <p className="mt-2 text-sm text-destructive">Couldn&apos;t load the cart.</p>}
      {cart && cart.items.length === 0 && (
        <p className="mt-1 text-sm text-muted-foreground">
          Empty. Your dishes appear here as Genie adds them.
        </p>
      )}
      {cart && cart.items.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">{cart.restaurant?.name}</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  <CartThumb name={i.name} arrived={arrived.has(i.dish_id)} />
                  <VegMark type={i.veg_type} />
                  <span>
                    {i.quantity}× {i.name}
                  </span>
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
          <BudgetBar total={cart.total_rupees} budget={cart.budget_rupees} />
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

/** A small photo of a dish in the cart (it's in the cart, so it fits the profile). */
function CartThumb({ name, arrived }: { name: string; arrived: boolean }) {
  const photo = dishImage({ name, allowed: true });
  if (!photo) return null;
  return (
    <Photo
      photo={photo}
      alt=""
      sizes="40px"
      className={cn("size-9 flex-none rounded-lg", arrived && "cart-arrive")}
    />
  );
}
