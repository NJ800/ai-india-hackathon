"use client";

import { AlertTriangle, Ban, Banknote, CreditCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { api, type ApiError, type CartView, type OrderView, type PreviewView } from "../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PageHeader,
  QuantityStepper,
  VegMark,
} from "../app/bits";
import { ACK_LABEL, istTime, rupees } from "../app/format";
import { openCheckout, usePaymentsConfig, type PaymentStart } from "../app/payments";
import { useSession } from "../app/session";
import { BudgetBar } from "../genie/cart-panel";
import { ReorderNotice } from "./reorder";
import { plural } from "@/lib/plural";

/** Errors that mean "this preview is no longer usable": show them and offer a fresh review. */
const STALE = new Set([
  "CART_CHANGED",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_NOT_FOUND",
  "PAYMENT_REFUNDED",
]);

function Totals({
  t,
}: {
  t: Pick<CartView, "subtotal_rupees" | "delivery_fee_rupees" | "taxes_rupees" | "total_rupees">;
}) {
  return (
    <dl className="num space-y-1.5 text-sm">
      <div className="flex justify-between text-muted-foreground">
        <dt>Items</dt>
        <dd>{rupees(t.subtotal_rupees)}</dd>
      </div>
      <div className="flex justify-between text-muted-foreground">
        <dt>Delivery</dt>
        <dd>{rupees(t.delivery_fee_rupees)}</dd>
      </div>
      <div className="flex justify-between text-muted-foreground">
        <dt>GST (5%)</dt>
        <dd>{rupees(t.taxes_rupees)}</dd>
      </div>
      <div className="flex justify-between border-t pt-2 text-base font-semibold">
        <dt>Total</dt>
        <dd data-testid="checkout-total">{rupees(t.total_rupees)}</dd>
      </div>
    </dl>
  );
}

/** Seconds until `iso`, ticking once a second; 0 once passed. */
function useSecondsLeft(iso: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  return iso ? Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000)) : 0;
}

export function CartPage() {
  const router = useRouter();
  const { cart, cartError, setCart, refreshCart } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [acks, setAcks] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const payments = usePaymentsConfig();
  const [method, setMethod] = useState<"COD" | "ONLINE">("COD");
  const online = method === "ONLINE" && payments?.enabled === true;
  const secondsLeft = useSecondsLeft(preview?.expires_at);
  const expired = preview !== null && secondsLeft === 0;

  function resetPreview() {
    setPreview(null);
    setAcks(new Set());
  }

  async function setQty(dishId: string, quantity: number) {
    setBusy(dishId);
    const r = await api<CartView>("/api/cart", {
      method: "PATCH",
      body: { dish_id: dishId, quantity },
    });
    setBusy(null);
    if (r.ok) {
      setCart(r.data);
      resetPreview(); // a changed cart needs a fresh preview
      setProblem(null);
    } else toast.error(r.error.message);
  }

  async function clear() {
    setBusy("clear");
    const r = await api<CartView>("/api/cart", { method: "DELETE" });
    setBusy(null);
    setConfirmClear(false);
    if (r.ok) {
      setCart(r.data);
      resetPreview();
    } else toast.error(r.error.message);
  }

  async function review() {
    setBusy("preview");
    setProblem(null);
    resetPreview();
    const r = await api<PreviewView>("/api/orders/preview", { method: "POST", body: {} });
    setBusy(null);
    if (r.ok) setPreview(r.data);
    else setProblem(r.error);
  }

  function placed(orderId: string, message: string) {
    refreshCart();
    toast.success(message);
    router.push(`/orders/${orderId}`);
  }

  function failed(e: ApiError) {
    setBusy(null);
    setProblem(e);
    if (STALE.has(e.code)) {
      resetPreview();
      refreshCart();
    }
  }

  /**
   * Pay online: the server re-checks everything and creates a Razorpay order for
   * the previewed total; Checkout takes the payment; the server verifies the
   * signature and only then places the order (or refunds if it no longer can).
   */
  async function payOnline() {
    if (!preview) return;
    setBusy("pay");
    setProblem(null);
    const s = await api<PaymentStart>("/api/payments/start", {
      method: "POST",
      body: { confirmation_id: preview.confirmation_id, acknowledgements: [...acks] },
    });
    if (!s.ok) return failed(s.error);
    const r = await openCheckout(s.data, (m) =>
      toast.error(`Payment failed: ${m}. You can retry.`),
    );
    if (r === "unavailable") {
      return failed({
        code: "CHECKOUT_UNAVAILABLE",
        message: "Couldn't open the payment page. Try again or pay on delivery.",
      });
    }
    if (r === null) {
      setBusy(null);
      toast("Payment cancelled. Nothing was charged or ordered.");
      return;
    }
    setBusy("verify");
    const v = await api<OrderView>("/api/payments/verify", { method: "POST", body: r });
    if (v.ok) return placed(v.data.order_id, "Paid and order placed");
    failed(v.error);
  }

  async function place() {
    if (!preview) return;
    if (online) return payOnline();
    setBusy("place");
    setProblem(null);
    const r = await api<OrderView>("/api/orders", {
      method: "POST",
      body: { confirmation_id: preview.confirmation_id, acknowledgements: [...acks] },
    });
    if (r.ok) return placed(r.data.order_id, "Order placed");
    failed(r.error);
  }

  if (cartError) return <ErrorState message="Couldn't load your cart." onRetry={refreshCart} />;
  if (!cart) return <ListSkeleton rows={3} />;

  if (cart.items.length === 0) {
    return (
      <div>
        <PageHeader title="Cart" />
        <EmptyState
          title="Your cart is empty"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild size="pill">
                <Link href="/">Browse restaurants</Link>
              </Button>
              <Button asChild size="pill" variant="outline">
                <Link href="/genie">Ask Genie</Link>
              </Button>
            </div>
          }
        >
          Add dishes from a restaurant&apos;s menu, or let Genie find something for you.
        </EmptyState>
      </div>
    );
  }

  const required = preview?.required_acknowledgements ?? [];
  const missingAcks = required.filter((a) => !acks.has(a));
  const blockedItems = cart.items.filter((i) => !i.allowed);
  const placeDisabledReason = !preview
    ? null
    : expired
      ? "This preview has expired. Review the order again."
      : missingAcks.length > 0
        ? `Tick ${missingAcks.length === 1 ? "the box" : "both boxes"} above to place this order.`
        : null;

  return (
    <div>
      <PageHeader
        title="Cart"
        description={
          cart.restaurant && (
            <>
              From{" "}
              <Link
                href={`/restaurants/${cart.restaurant.restaurant_id}`}
                className="text-foreground underline underline-offset-2"
              >
                {cart.restaurant.name}
              </Link>
              {cart.eta_min !== null && <span className="num"> · about {cart.eta_min} min</span>}
            </>
          )
        }
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmClear(true)}
            disabled={busy !== null}
          >
            Clear cart
          </Button>
        }
      />
      <ReorderNotice />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section aria-labelledby="items-h" className="space-y-4">
          <h2 id="items-h" className="sr-only">
            Items
          </h2>
          <ul className="divide-y rounded-xl border bg-card" data-testid="cart-items">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex items-center gap-3 px-4 py-3.5">
                <VegMark type={i.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{i.name}</p>
                  <p className="num text-sm text-muted-foreground">
                    {rupees(i.unit_price_rupees)} each
                  </p>
                  {i.blocked_reasons.map((b, k) => (
                    <p
                      key={k}
                      className="mt-1 inline-flex items-center gap-1 text-xs text-destructive"
                    >
                      <Ban className="size-3" aria-hidden /> {b.message}
                    </p>
                  ))}
                </div>
                <QuantityStepper
                  name={i.name}
                  quantity={i.quantity}
                  disabled={busy !== null}
                  onChange={(n) => void setQty(i.dish_id, n)}
                />
                <span className="num w-20 text-right text-sm font-medium">
                  {rupees(i.line_total_rupees)}
                </span>
              </li>
            ))}
          </ul>
          {cart.warnings.map((w) => (
            <p
              key={w.code}
              role="note"
              className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              {w.message}
            </p>
          ))}
          {blockedItems.length > 0 && (
            <ErrorState message="Some items no longer fit your profile. Remove them to check out." />
          )}
        </section>

        <aside
          aria-labelledby="checkout-h"
          className="h-fit rounded-xl border bg-card p-5 lg:sticky lg:top-24"
        >
          <h2 id="checkout-h" className="text-xl font-medium">
            {preview ? "Confirm your order" : "Checkout"}
          </h2>

          {!preview ? (
            <>
              <div className="mt-4">
                <Totals t={cart} />
                <BudgetBar total={cart.total_rupees} budget={cart.budget_rupees} />
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Next you&apos;ll see the final price and confirm. Nothing is ordered until you press
                Place order.
              </p>
              {problem && (
                <div className="mt-3">
                  <ErrorState message={problem.message} />
                </div>
              )}
              <Button
                size="pill-lg"
                className="mt-4 w-full"
                onClick={() => void review()}
                disabled={busy !== null || blockedItems.length > 0}
              >
                {busy === "preview"
                  ? "Checking…"
                  : problem && STALE.has(problem.code)
                    ? "Review again"
                    : "Review order"}
              </Button>
            </>
          ) : (
            <div data-testid="preview">
              <ul className="num mt-4 space-y-1 text-sm">
                {preview.items.map((i) => (
                  <li key={i.dish_id} className="flex justify-between gap-3">
                    <span>
                      {i.quantity}× {i.name}
                    </span>
                    <span>{rupees(i.line_total_rupees)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 border-t pt-3">
                <Totals t={preview} />
              </div>
              <p className="num mt-3 text-xs text-muted-foreground">
                Arrives in about {preview.eta_min} min ·{" "}
                {expired ? (
                  <span className="text-destructive">preview expired</span>
                ) : (
                  <>
                    price held until {istTime(preview.expires_at)} IST (
                    {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")})
                  </>
                )}
              </p>

              {required.length > 0 && (
                <fieldset
                  className="mt-4 space-y-3 rounded-lg border border-warning/50 bg-warning-soft p-3"
                  data-testid="acks"
                >
                  <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
                    <AlertTriangle className="size-4 text-warning" aria-hidden /> Please confirm
                  </legend>
                  {required.map((a) => (
                    <div key={a} className="flex items-start gap-2.5">
                      <Checkbox
                        id={`ack-${a}`}
                        className="mt-0.5 bg-card"
                        checked={acks.has(a)}
                        onCheckedChange={(c) =>
                          setAcks((s) => {
                            const n = new Set(s);
                            if (c === true) n.add(a);
                            else n.delete(a);
                            return n;
                          })
                        }
                      />
                      <Label htmlFor={`ack-${a}`} className="leading-snug font-normal">
                        {ACK_LABEL[a]?.(preview.total_rupees, preview.budget_rupees) ?? a}
                      </Label>
                    </div>
                  ))}
                </fieldset>
              )}

              {payments?.enabled && (
                <fieldset className="mt-4" data-testid="pay-method">
                  <legend className="mb-2 text-sm font-medium">Payment</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["COD", "Pay on delivery", Banknote],
                        ["ONLINE", "Pay online", CreditCard],
                      ] as const
                    ).map(([value, label, Icon]) => (
                      <label
                        key={value}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                          method === value ? "border-primary bg-primary/5" : "hover:bg-muted",
                        )}
                      >
                        <input
                          type="radio"
                          name="pay-method"
                          value={value}
                          checked={method === value}
                          onChange={() => setMethod(value)}
                          disabled={busy !== null}
                          className="sr-only"
                        />
                        <Icon className="size-4 shrink-0" aria-hidden />
                        {label}
                      </label>
                    ))}
                  </div>
                  {method === "ONLINE" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Razorpay test mode: no real money moves. Test card 4100 2800 0000 1007, any
                      future date and CVV. The order is placed only after the payment is verified;
                      if it can&apos;t be placed, you&apos;re refunded in full.
                    </p>
                  )}
                </fieldset>
              )}

              {problem && (
                <div className="mt-3">
                  <ErrorState message={problem.message} />
                </div>
              )}
              <Button
                size="pill-lg"
                className="mt-4 w-full"
                onClick={() => void place()}
                disabled={busy !== null || placeDisabledReason !== null}
                aria-describedby={placeDisabledReason ? "place-reason" : undefined}
              >
                {busy === "place"
                  ? "Placing…"
                  : busy === "pay"
                    ? "Waiting for payment…"
                    : busy === "verify"
                      ? "Verifying payment…"
                      : online
                        ? `Pay ${rupees(preview.total_rupees)} & place order`
                        : `Place order · ${rupees(preview.total_rupees)}`}
              </Button>
              {placeDisabledReason && (
                <p
                  id="place-reason"
                  className={cn(
                    "mt-2 text-xs",
                    expired ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {placeDisabledReason}
                </p>
              )}
              <div className="mt-2 flex justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={resetPreview} disabled={busy !== null}>
                  Back to cart
                </Button>
                {expired && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void review()}
                    disabled={busy !== null}
                  >
                    Review again
                  </Button>
                )}
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                If the cart changes after this preview, the order is refused and you review it
                again.
              </p>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear your cart?"
        description={`This removes all ${plural(cart.item_count, "item")} from ${cart.restaurant?.name ?? "your cart"}.`}
        confirmLabel="Clear cart"
        destructive
        busy={busy === "clear"}
        onConfirm={() => void clear()}
      />
    </div>
  );
}
