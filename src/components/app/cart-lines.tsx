"use client";

import { Repeat2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api, rupees, type CartView, type MenuView } from "../api";
import { QuantityStepper, VegMark } from "./bits";
import { Photo } from "./photo";
import { dishImage } from "./pick-image";
import { useSession } from "./session";
import { swapOptions } from "./swap";
import { TicketLine } from "./ticket";

type Line = CartView["items"][number];

/**
 * The cart's lines on an editable ticket: photo, quantity, remove and swap,
 * all straight through the cart API (no Genie message). The server re-checks
 * diet, allergens, hours and limits on every change.
 */
export function CartLines({
  cart,
  arrived,
  onChanged,
}: {
  cart: CartView;
  arrived?: ReadonlySet<string>;
  /** Called after every successful change (checkout drops its preview then). */
  onChanged?: () => void;
}) {
  const { setCart: setSessionCart } = useSession();
  const setCart = (next: CartView) => {
    setSessionCart(next);
    onChanged?.();
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuView | null>(null);

  async function setQty(dishId: string, quantity: number) {
    if (busy) return;
    setBusy(dishId);
    const r = await api<CartView>("/api/cart", {
      method: "PATCH",
      body: { dish_id: dishId, quantity },
    });
    setBusy(null);
    if (r.ok) setCart(r.data);
    else toast.error(r.error.message);
  }

  async function openSwap(line: Line) {
    setSwapFor((cur) => (cur === line.dish_id ? null : line.dish_id));
    if (!menu && cart.restaurant) {
      const r = await api<MenuView>(`/api/restaurants/${cart.restaurant.restaurant_id}/menu`);
      if (r.ok) setMenu(r.data);
      else toast.error(r.error.message);
    }
  }

  async function swap(line: Line, to: { dish_id: string; name: string }) {
    if (busy) return;
    setBusy(line.dish_id);
    const removed = await api<CartView>("/api/cart", {
      method: "PATCH",
      body: { dish_id: line.dish_id, quantity: 0 },
    });
    if (!removed.ok) {
      setBusy(null);
      toast.error(removed.error.message);
      return;
    }
    const added = await api<CartView>("/api/cart", {
      method: "POST",
      body: { dish_id: to.dish_id, quantity: line.quantity },
    });
    if (added.ok) {
      setCart(added.data);
      toast.success(`Swapped ${line.name} for ${to.name}`);
    } else {
      // Put the original back so a failed swap never empties the line.
      const back = await api<CartView>("/api/cart", {
        method: "POST",
        body: { dish_id: line.dish_id, quantity: line.quantity },
      });
      if (back.ok) setCart(back.data);
      toast.error(added.error.message);
    }
    setBusy(null);
    setSwapFor(null);
  }

  const inCart = new Set(cart.items.map((i) => i.dish_id));
  return (
    <>
      {cart.items.map((i, idx) => {
        const photo = dishImage({ name: i.name, allowed: true });
        const options = swapFor === i.dish_id && menu ? swapOptions(menu.dishes, i, inCart) : [];
        return (
          <TicketLine
            key={i.dish_id}
            index={idx}
            quantity={i.quantity}
            name={i.name}
            price={i.line_total_rupees}
            mark={<VegMark type={i.veg_type} />}
            reason={i.allowed ? undefined : i.blocked_reasons[0]?.message}
            reasonTone="alert"
            photo={
              photo ? (
                <Photo
                  photo={photo}
                  sizes="56px"
                  alt=""
                  className={cn("size-full", arrived?.has(i.dish_id) && "cart-arrive")}
                />
              ) : undefined
            }
            action={
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <QuantityStepper
                    name={i.name}
                    quantity={i.quantity}
                    disabled={busy !== null}
                    onChange={(q) => void setQty(i.dish_id, q)}
                  />
                  <button
                    type="button"
                    onClick={() => void openSwap(i)}
                    aria-expanded={swapFor === i.dish_id}
                    aria-label={`Swap ${i.name}`}
                    className="inline-flex h-10 items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium text-muted-foreground hover:bg-surface-3 hover:text-foreground pointer-coarse:h-11"
                  >
                    <Repeat2 className="size-4" aria-hidden /> Swap
                  </button>
                  <button
                    type="button"
                    onClick={() => void setQty(i.dish_id, 0)}
                    disabled={busy !== null}
                    aria-label={`Remove ${i.name}`}
                    className="inline-flex size-10 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-surface-3 hover:text-foreground pointer-coarse:size-11"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
                {swapFor === i.dish_id && (
                  <div data-testid="swap-options" className="rounded-[10px] bg-surface-3/70 p-1.5">
                    {!menu ? (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">Finding dishes…</p>
                    ) : options.length === 0 ? (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">
                        Nothing else here fits your profile.
                      </p>
                    ) : (
                      <ul>
                        {options.map((o) => (
                          <li key={o.dish_id}>
                            <button
                              type="button"
                              onClick={() => void swap(i, o)}
                              disabled={busy !== null}
                              className="flex min-h-11 w-full items-center gap-2 rounded-[8px] px-2 text-left text-xs hover:bg-surface-2"
                            >
                              <VegMark type={o.veg_type} />
                              <span className="min-w-0 flex-1">{o.name}</span>
                              <span className="num">{rupees(o.price_rupees)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            }
          />
        );
      })}
    </>
  );
}
