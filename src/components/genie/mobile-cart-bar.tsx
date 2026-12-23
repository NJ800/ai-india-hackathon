"use client";

import { ShoppingBag } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { plural } from "@/lib/plural";
import { rupees } from "../api";
import { ORDER_STATUS_LABEL } from "../app/format";
import { useOrder } from "../app/order-tracking";
import { useSession } from "../app/session";
import { CartPanel } from "./cart-panel";
import { OrderCard } from "./order-card";

/** Below 860 px the cart leaves the page and lives behind this bar (BRIEF §7). */
export const MOBILE_QUERY = "(max-width: 859.98px)";

export function useIsMobile(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(MOBILE_QUERY);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false, // server: desktop layout
  );
}

const ACTIVE = new Set(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);

/** "1 dish · ₹116.60 · 30 min · View cart"; after ordering: "Preparing · about 22 min · Track". */
export function MobileCartBar({
  orderId,
  onChange,
}: {
  orderId: string | null;
  onChange?: () => void;
}) {
  const { cart } = useSession();
  const { order } = useOrder(orderId);
  const [open, setOpen] = useState(false);
  // Minutes to arrival tick on their own; never read the clock during render.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const tracking = order && ACTIVE.has(order.status) && (!cart || cart.items.length === 0);
  const hasCart = cart && cart.items.length > 0;
  if (!tracking && !hasCart) return null;

  let text: string;
  if (tracking) {
    const mins = Math.max(0, Math.round((Date.parse(order.expected_delivery_at) - now) / 60000));
    text = `${ORDER_STATUS_LABEL[order.status] ?? order.status} · about ${mins} min · Track`;
  } else {
    const parts = [plural(cart!.item_count, "dish", "dishes"), rupees(cart!.total_rupees)];
    if (cart!.eta_min) parts.push(`${cart!.eta_min} min`);
    text = `${parts.join(" · ")} · View cart`;
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          data-testid="mobile-cart-bar"
          className="num flex min-h-11 w-full items-center gap-2 rounded-full bg-live-soft px-4 text-left text-sm font-medium text-live"
        >
          <ShoppingBag className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{text}</span>
        </button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto rounded-t-2xl">
        <SheetHeader>
          <SheetTitle className="font-heading text-xl">
            {tracking ? "Your order" : "Your cart"}
          </SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          <CartPanel bare />
          <OrderCard orderId={orderId} onChange={onChange} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
