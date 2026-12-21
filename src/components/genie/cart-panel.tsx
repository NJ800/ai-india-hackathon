"use client";

import { useEffect, useState } from "react";
import { api, rupees, type CartView } from "../api";

/** Live cart: re-fetched from /api/cart whenever `version` changes (after any cart tool). */
export function CartPanel({ version }: { version: number }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void api<CartView>("/api/cart").then((r) => {
      if (!live) return;
      if (r.ok) {
        setCart(r.data);
        setFailed(false);
      } else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [version]);

  return (
    <section
      aria-labelledby="cart-h"
      className="rounded-lg border border-neutral-200 p-4"
      data-testid="cart-panel"
    >
      <h2 id="cart-h" className="font-semibold">
        Cart
      </h2>
      {failed && <p className="mt-2 text-sm text-red-700">Couldn&apos;t load the cart.</p>}
      {cart && cart.items.length === 0 && (
        <p className="mt-2 text-sm text-neutral-500">Empty. Ask Genie for something to eat.</p>
      )}
      {cart && cart.items.length > 0 && (
        <>
          <p className="mt-1 text-sm text-neutral-600">{cart.restaurant?.name}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex justify-between gap-2">
                <span>
                  {i.quantity}× {i.name}
                </span>
                <span className="tabular-nums">{rupees(i.line_total_rupees)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-0.5 border-t border-neutral-200 pt-2 text-xs text-neutral-600">
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd className="tabular-nums">{rupees(cart.delivery_fee_rupees)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>GST 5%</dt>
              <dd className="tabular-nums">{rupees(cart.taxes_rupees)}</dd>
            </div>
            <div className="flex justify-between text-sm font-semibold text-neutral-900">
              <dt>Total</dt>
              <dd className="tabular-nums" data-testid="cart-total">
                {rupees(cart.total_rupees)}
              </dd>
            </div>
            {cart.eta_min !== null && (
              <div className="flex justify-between">
                <dt>ETA</dt>
                <dd>{cart.eta_min} min</dd>
              </div>
            )}
          </dl>
          {cart.warnings.map((w) => (
            <p key={w.code} className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
              {w.message}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
