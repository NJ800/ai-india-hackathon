"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { api, rupees, type CartView } from "../api";
import { QuantityStepper, VegMark } from "../app/bits";
import { Celebrate } from "../app/celebrate";
import { allergenLabel } from "../app/format";
import { Photo } from "../app/photo";
import { dishImage } from "../app/pick-image";
import { PriceSummary } from "../app/price-summary";
import { useSession } from "../app/session";
import { Stamp } from "../app/stamp";
import { Ticket, TicketLine } from "../app/ticket";

/**
 * The confirm card (docs/design/BRIEF.md §5): shown under every successful
 * preview_order. Its buttons only SEND MESSAGES ("Yes, cash on delivery");
 * they never place an order. The place_order gate on the server decides,
 * exactly as if the user had typed the words.
 */

/** Texts the buttons send. Both must pass the gate's isAffirmative() (tested). */
export const CONFIRM_TEXT = { en: "Yes, cash on delivery", hi: "Haan, cash on delivery" } as const;
export const RECHECK_TEXT = "Please check the price again";

export type CardState =
  | "ready" // one yes places it
  | "needs-ack" // over budget / over ₹2,000: first of two yeses
  | "after-first-yes" // the gate asked for the second yes: it must be typed
  | "placing"
  | "placed"
  | "expired"
  | "cart-changed"
  | "replaced"; // a newer summary exists

export interface CardFacts {
  acks: number;
  placed: boolean;
  newer: boolean;
  cartChanged: boolean;
  expired: boolean;
  secondAsked: boolean;
  active: boolean; // the newest summary, nothing sent after it
  busy: boolean;
}

/** Pure: which state a summary card is in. Order matters (placed beats everything). */
export function cardState(f: CardFacts): CardState {
  if (f.placed) return "placed";
  if (f.newer) return "replaced";
  if (f.cartChanged) return "cart-changed";
  if (f.expired) return "expired";
  if (f.secondAsked) return "after-first-yes";
  if (f.busy && f.active) return "placing";
  return f.acks > 0 ? "needs-ack" : "ready";
}

export interface PreviewData {
  confirmation_id: string;
  expires_at: string;
  restaurant: { restaurant_id: string; name: string };
  items: {
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_rupees: number;
    line_total_rupees: number;
  }[];
  subtotal_rupees: number;
  delivery_fee_rupees: number;
  taxes_rupees: number;
  total_rupees: number;
  budget_rupees: number;
  eta_min: number;
  required_acknowledgements: string[];
}

const ACK_TEXT: Record<string, string> = {
  over_budget: "over your budget",
  high_value: "over ₹2,000",
};

function useCountdown(expiresAt: string, live: boolean): number {
  const end = Date.parse(expiresAt);
  const [left, setLeft] = useState(() => Math.max(0, Math.round((end - Date.now()) / 1000)));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [end, live]);
  return left;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const RING = 2 * Math.PI * 8; // r = 8 in a 20 px ring

/** A ring that empties with the price hold. Decorative: the text beside it gives the time. */
function HoldRing({ left, total }: { left: number; total: number }) {
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <svg viewBox="0 0 20 20" className="size-5 -rotate-90" aria-hidden>
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" className="stroke-muted" />
      <circle
        cx="10"
        cy="10"
        r="8"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={RING}
        strokeDashoffset={RING * (1 - share)}
        className="hold-ring stroke-primary"
      />
    </svg>
  );
}

/** Order placed: a drawn tick, then (only when it just happened, live) one burst. */
function PlacedNote({ celebrate }: { celebrate: boolean }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground" data-testid="placed-note">
      <span className="relative grid size-6 place-items-center rounded-full bg-success-soft text-success">
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
          <path
            d="M3.5 8.5 6.5 11.5 12.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={celebrate ? "tick-draw" : undefined}
          />
        </svg>
        {celebrate && <Celebrate delay={300} />}
      </span>
      You confirmed this order.
    </p>
  );
}

function dishFacts(item: CartView["items"][number] | undefined): string {
  if (!item) return "";
  const spice = item.spice_level ? `Spice ${item.spice_level} of 5` : "Not spicy";
  const allergens = item.allergens?.length
    ? `contains ${item.allergens.map(allergenLabel).join(", ")}`
    : "No allergens listed"; // never "allergen-free": the data may not tag everything
  return `${spice} · ${allergens}`;
}

export function ConfirmCard({
  preview,
  facts,
  cart,
  hindi,
  onlineEnabled,
  onSend,
  onChangeIt,
  onCartEdited,
}: {
  preview: PreviewData;
  facts: Omit<CardFacts, "expired">;
  cart: CartView | null;
  hindi: boolean;
  onlineEnabled: boolean;
  onSend: (text: string) => void;
  onChangeIt: () => void;
  /** Called after a quantity edit on the ticket changed the cart. */
  onCartEdited?: () => void;
}) {
  // Edited on this ticket (quantity steppers): the cart no longer matches this summary.
  const [edited, setEdited] = useState(false);
  const cartChanged = facts.cartChanged || edited;
  const open = !facts.placed && !facts.newer && !cartChanged && facts.active;
  const left = useCountdown(preview.expires_at, open);
  const state = cardState({ ...facts, cartChanged, expired: left <= 0 });
  // The ring's full length: the hold left when this card first showed.
  const [holdTotal] = useState(left);
  // Celebrate only a placement seen live: a card that was already placed when it
  // first rendered (history, reload) shows the tick without a burst. A card turns
  // "placed" only when place_order succeeded with its confirmation id, so an order
  // that needs two yeses never celebrates early.
  const firstState = useRef(state);
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    if (state !== "placed" || firstState.current === "placed") return;
    firstState.current = "placed";
    const t = setTimeout(() => setCelebrate(true), 0);
    return () => clearTimeout(t);
  }, [state]);
  const photo = preview.items[0] ? dishImage({ name: preview.items[0].name, allowed: true }) : null;
  const [pay, setPay] = useState<"cod" | "online">("cod");
  const acks = preview.required_acknowledgements;
  const byId = new Map((cart?.items ?? []).map((i) => [i.dish_id, i]));
  const actionable = (state === "ready" || state === "needs-ack") && facts.active;
  // Quantity edits on the ticket go straight to the cart (no Genie message). The
  // server ties a confirmation to the exact cart, so the card then asks for a
  // fresh price instead of pretending the old total still holds.
  const { setCart } = useSession();
  const [editing, setEditing] = useState(false);
  async function editQuantity(dishId: string, quantity: number) {
    setEditing(true);
    const r = await api<CartView>("/api/cart", {
      method: "PATCH",
      body: { dish_id: dishId, quantity },
    });
    setEditing(false);
    if (r.ok) {
      setCart(r.data);
      setEdited(true);
      onCartEdited?.();
    } else toast.error(r.error.message);
  }

  const live = state === "placed" && celebrate;
  const variant =
    state === "placed"
      ? "confirmed"
      : state === "replaced" || state === "expired" || state === "cart-changed"
        ? "past"
        : "printing";

  return (
    <section
      className={cn("my-2 max-w-md text-sm", state === "replaced" && "opacity-70")}
      data-testid="confirm-card"
      data-state={state}
      aria-label={`Order summary, ${preview.restaurant.name}`}
    >
      {acks.length > 0 && (
        <p
          role="note"
          data-testid="ack-notice"
          className="mb-1 rounded-t-[12px] bg-warning-soft px-4 py-2 font-medium text-warning"
        >
          This order ({rupees(preview.total_rupees)}) is{" "}
          {acks.map((a) => ACK_TEXT[a] ?? a).join(" and ")}. You&apos;ll be asked to confirm twice
          before it is placed.
        </p>
      )}
      <Ticket
        as="div"
        variant={variant}
        title={
          <span className="confirm-pop flex items-center gap-3">
            {photo && (
              <Photo
                photo={photo}
                sizes="64px"
                alt=""
                className="size-12 flex-none rounded-photo"
              />
            )}
            {preview.restaurant.name}
          </span>
        }
        meta={`Arrives in about ${preview.eta_min} min`}
        stamp={state === "placed" ? <Stamp status="CONFIRMED" land={live} /> : undefined}
        footer={
          <>
            <PriceSummary price={preview} />
            <div className="mt-3">
              {state === "placed" && <PlacedNote celebrate={celebrate} />}
              {state === "replaced" && (
                <p className="text-muted-foreground">Replaced by a newer summary below.</p>
              )}
              {state === "after-first-yes" && (
                <p className="font-medium text-warning" data-testid="second-yes-note">
                  Not placed yet. Confirm once more to spend {rupees(preview.total_rupees)}: type
                  yes below.
                </p>
              )}
              {(state === "expired" || state === "cart-changed") && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-warning">
                    {state === "expired"
                      ? "Price expired."
                      : "Your cart changed, so this total no longer holds."}
                  </p>
                  {facts.active && (
                    <Button
                      type="button"
                      className="h-11 rounded-[10px] bg-action px-4 text-action-ink hover:bg-action/90"
                      onClick={() => onSend(RECHECK_TEXT)}
                    >
                      Check price again
                    </Button>
                  )}
                </div>
              )}
              {(state === "ready" || state === "needs-ack" || state === "placing") && (
                <div
                  className="space-y-3"
                  data-testid={facts.active ? "payment-choice" : undefined}
                >
                  <p className="num flex items-center gap-2 text-[13px] text-muted-foreground">
                    <HoldRing left={left} total={holdTotal} />
                    Price held for {mmss(left)}
                  </p>
                  {onlineEnabled && facts.active && (
                    <div
                      role="radiogroup"
                      aria-label="Payment"
                      className="inline-flex rounded-[10px] bg-surface-3 p-0.5 text-[13px]"
                    >
                      {(["cod", "online"] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={pay === p}
                          onClick={() => setPay(p)}
                          className={cn(
                            "min-h-10 rounded-[8px] px-3",
                            pay === p
                              ? "bg-surface-2 font-medium text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {p === "cod" ? "Pay on delivery" : "Pay online (test mode)"}
                        </button>
                      ))}
                    </div>
                  )}
                  {facts.active && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 shrink-0 rounded-[10px] px-4 max-[860px]:flex-1"
                        onClick={onChangeIt}
                        disabled={state === "placing"}
                      >
                        Change it
                      </Button>
                      {pay === "online" && onlineEnabled ? (
                        <Button
                          asChild
                          className="h-auto min-h-11 min-w-0 flex-1 rounded-[10px] bg-action whitespace-normal text-action-ink hover:bg-action/90"
                        >
                          <Link href="/cart" data-testid="pay-online-hint">
                            Pay online at checkout
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          className="h-auto min-h-11 min-w-0 flex-[2] rounded-[10px] bg-action py-2 whitespace-normal text-action-ink hover:bg-action/90 max-[860px]:basis-full"
                          disabled={!actionable || editing}
                          onClick={() => onSend(hindi ? CONFIRM_TEXT.hi : CONFIRM_TEXT.en)}
                        >
                          {state === "needs-ack"
                            ? "Confirm, 1 of 2 · cash on delivery"
                            : "Place order · cash on delivery"}
                        </Button>
                      )}
                    </div>
                  )}
                  {onlineEnabled && facts.active && pay === "online" && (
                    <p className="text-[13px] text-muted-foreground">Test mode, no real money.</p>
                  )}
                </div>
              )}
            </div>
          </>
        }
      >
        {preview.items.map((i, idx) => {
          const c = byId.get(i.dish_id);
          const p = dishImage({ name: i.name, allowed: true });
          return (
            <TicketLine
              key={i.dish_id}
              index={idx}
              quantity={i.quantity}
              name={i.name}
              price={i.line_total_rupees}
              mark={c ? <VegMark type={c.veg_type} /> : undefined}
              reason={c ? dishFacts(c) : undefined}
              photo={p ? <Photo photo={p} sizes="56px" alt="" className="size-full" /> : undefined}
              action={
                actionable && c ? (
                  <QuantityStepper
                    name={i.name}
                    quantity={c.quantity}
                    disabled={editing}
                    onChange={(q) => void editQuantity(i.dish_id, q)}
                  />
                ) : undefined
              }
            />
          );
        })}
      </Ticket>
    </section>
  );
}
