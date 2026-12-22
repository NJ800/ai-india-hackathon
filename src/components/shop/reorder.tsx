"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { api, rupees, type CartView } from "../api";
import { ConfirmDialog } from "../app/bits";
import { useSession } from "../app/session";

/** What POST /api/orders/reorder reports besides the new cart. */
interface ReorderResult {
  source: string;
  added: { dish_id: string; name: string; quantity: number }[];
  dropped: { dish_id: string; name: string; code: string; message: string }[];
  price_changes: { dish_id: string; name: string; was_rupees: number; now_rupees: number }[];
}

const NOTICE_KEY = "twiggy:reorder";

/**
 * Re-adds a past order (or "your usual") to the cart, then opens checkout.
 * The server checks every item again; placing still needs preview + confirm.
 */
export function ReorderButton({
  target,
  label = "Reorder",
  variant = "outline",
  className,
}: {
  target: { order_id: string } | { usual: true };
  label?: string;
  variant?: "outline" | "default" | "secondary";
  className?: string;
}) {
  const router = useRouter();
  const { setCart } = useSession();
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(replace: boolean) {
    setBusy(true);
    setError(null);
    const r = await api<{ reorder: ReorderResult; cart: CartView }>("/api/orders/reorder", {
      method: "POST",
      body: { ...target, ...(replace ? { replace_cart: true } : {}) },
    });
    setBusy(false);
    if (r.ok) {
      setConfirmReplace(false);
      setCart(r.data.cart);
      sessionStorage.setItem(NOTICE_KEY, JSON.stringify(r.data.reorder));
      router.push("/cart");
      return;
    }
    if (r.error.code === "CART_NOT_EMPTY") return setConfirmReplace(true);
    setConfirmReplace(false);
    setError(
      r.error.code === "NOTHING_TO_REORDER"
        ? "None of those items can be ordered right now (closed, changed, or not right for your profile)."
        : r.error.message,
    );
  }

  return (
    <div className={className}>
      <Button
        type="button"
        size="pill-sm"
        variant={variant}
        disabled={busy}
        onClick={() => void run(false)}
        data-testid="reorder"
      >
        <RotateCcw aria-hidden /> {busy ? "Adding…" : label}
      </Button>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive" data-testid="reorder-error">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title="Replace your cart?"
        description="Your cart already has items. Reordering replaces them. Nothing is ordered until you review and confirm."
        confirmLabel="Replace cart"
        busy={busy}
        onConfirm={() => void run(true)}
      />
    </div>
  );
}

const noSubscribe = () => () => {};

/** On /cart after a reorder: what was dropped or repriced, read once from sessionStorage. */
export function ReorderNotice() {
  const raw = useSyncExternalStore(
    noSubscribe,
    () => sessionStorage.getItem(NOTICE_KEY),
    () => null,
  );
  const [dismissed, setDismissed] = useState(false);
  if (!raw || dismissed) return null;
  let r: ReorderResult;
  try {
    r = JSON.parse(raw) as ReorderResult;
  } catch {
    return null;
  }
  const close = () => {
    sessionStorage.removeItem(NOTICE_KEY);
    setDismissed(true);
  };
  return (
    <div
      role="status"
      data-testid="reorder-notice"
      className="mb-4 rounded-xl border border-primary/40 bg-primary/5 px-4 py-3 text-sm"
    >
      <p className="font-medium">
        Added {r.added.map((a) => `${a.quantity}× ${a.name}`).join(", ")} again. Review and confirm
        below.
      </p>
      {r.dropped.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-muted-foreground">
          {r.dropped.map((d) => (
            <li key={d.dish_id}>
              Left out {d.name}: {d.message}
            </li>
          ))}
        </ul>
      )}
      {r.price_changes.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-muted-foreground">
          {r.price_changes.map((p) => (
            <li key={p.dish_id}>
              {p.name} is now {rupees(p.now_rupees)} (was {rupees(p.was_rupees)})
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={close} className="mt-1 text-xs underline">
        Dismiss
      </button>
    </div>
  );
}
