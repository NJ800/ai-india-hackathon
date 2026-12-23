"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { CartView } from "../api";
import { rupees } from "../app/format";

/** The menu's cart bar: item count, total incl. delivery and GST, View cart. */
export function CartSummary({ cart }: { cart: CartView }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur-sm">
      <div className="container-fluid flex items-center justify-between gap-3 py-3">
        <p className="num text-sm">
          <span className="font-medium">
            {cart.item_count} item{cart.item_count === 1 ? "" : "s"}
          </span>{" "}
          · {rupees(cart.total_rupees)} incl. delivery and GST
        </p>
        <Button asChild size="pill">
          <Link href="/cart">
            <ShoppingBag aria-hidden /> View cart
          </Link>
        </Button>
      </div>
    </div>
  );
}
