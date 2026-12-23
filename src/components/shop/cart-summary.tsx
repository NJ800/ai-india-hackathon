"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { CartView } from "../api";
import { rupees } from "../app/format";

/**
 * Height the docked bar takes from the bottom of the screen (bar + gap).
 * The page reserves it as bottom padding and as scroll padding, so the bar
 * never covers a dish, price, allergen line or button (BRIEF_V2 fix 1).
 */
export const CART_BAR_SPACE = "6.5rem";

/** The menu's cart bar, docked to the bottom: item count, total incl. delivery and GST, View cart. */
export function CartSummary({ cart }: { cart: CartView }) {
  // While the bar is up: the whole page (footer included) ends above it, keyboard
  // focus and in-page links scroll targets clear of it, and toasts sit above it.
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("has-cart-bar");
    html.style.scrollPaddingBottom = CART_BAR_SPACE;
    document.body.style.paddingBottom = CART_BAR_SPACE;
    return () => {
      html.classList.remove("has-cart-bar");
      html.style.scrollPaddingBottom = "";
      document.body.style.paddingBottom = "";
    };
  }, []);
  return (
    <div
      data-testid="menu-cart-bar"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="container-fluid">
        <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-full border bg-card/95 py-2 pr-2 pl-5 shadow-[var(--lift)] backdrop-blur-md">
          <p className="num min-w-0 text-sm">
            <span className="font-semibold">
              {cart.item_count} item{cart.item_count === 1 ? "" : "s"}
            </span>{" "}
            · {rupees(cart.total_rupees)}
            <span className="block text-xs text-muted-foreground sm:inline sm:text-sm sm:text-foreground">
              {" "}
              incl. delivery and GST
            </span>
          </p>
          <Button asChild size="pill">
            <Link href="/cart">
              <ShoppingBag aria-hidden /> View cart
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
