"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, type CartView } from "../api";
import { ConfirmDialog } from "./bits";
import { flyToCart } from "./fly-to-cart";
import { useSession } from "./session";

export interface AddableDish {
  dish_id: string;
  name: string;
  restaurant_name?: string;
}

/**
 * Add a dish straight to the cart through the REST API: no Genie message, and
 * the server still checks diet, allergens, opening hours and the one-restaurant
 * rule. A dish from another restaurant asks before replacing the cart.
 * Returns `add` plus the dialog to render once.
 */
export function useAddToCart() {
  const { cart, setCart } = useSession();
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ dish: AddableDish; from: HTMLElement | null } | null>(
    null,
  );

  async function add(dish: AddableDish, from: HTMLElement | null = null, replace = false) {
    if (pending) return; // no double submits
    setPending(dish.dish_id);
    const r = await api<CartView>("/api/cart", {
      method: "POST",
      body: { dish_id: dish.dish_id, quantity: 1, ...(replace ? { replace_cart: true } : {}) },
    });
    setPending(null);
    if (r.ok) {
      setCart(r.data);
      setConflict(null);
      flyToCart(from);
      toast.success(`Added ${dish.name}`);
    } else if (r.error.code === "CART_RESTAURANT_CONFLICT") {
      setConflict({ dish, from });
    } else toast.error(r.error.message);
  }

  const dialog = (
    <ConfirmDialog
      open={conflict !== null}
      onOpenChange={(o) => !o && setConflict(null)}
      title="Start a new cart?"
      description={
        conflict
          ? `Your cart has dishes from ${cart?.restaurant?.name ?? "another restaurant"}. A cart holds one restaurant. Replace it with ${conflict.dish.name}${
              conflict.dish.restaurant_name ? ` from ${conflict.dish.restaurant_name}` : ""
            }?`
          : ""
      }
      confirmLabel="Replace cart"
      cancelLabel="Keep current cart"
      busy={pending !== null}
      onConfirm={() => conflict && void add(conflict.dish, conflict.from, true)}
    />
  );

  return { add, pending, dialog };
}
