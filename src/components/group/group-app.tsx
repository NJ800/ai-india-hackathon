"use client";

import { Copy, Lock, LockOpen, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, rupees, type PreviewView } from "../api";
import { ConfirmDialog, QuantityStepper, VegMark } from "../app/bits";

interface Person {
  member_id: string;
  name: string;
  is_owner: boolean;
  is_me: boolean;
  diet: string | null;
  allergens: string[];
  items: { dish_id: string; name: string; quantity: number; line_rupees: number }[];
  subtotal_rupees: number;
}

interface GroupState {
  group_id: string;
  status: "open" | "locked" | "placed";
  version: number;
  expires_at: string;
  expired: boolean;
  restaurant: { restaurant_id: string; name: string; is_open: boolean };
  me: { member_id: string; name: string; is_owner: boolean };
  people: Person[];
  item_count: number;
  subtotal_rupees: number;
  share_token?: string;
  order_id?: string | null;
}

interface MenuDish {
  dish_id: string;
  name: string;
  price_rupees: number;
  veg_type: string;
  allergens: string[] | null;
  allowed: boolean;
  blocked_reasons: { code: string; message: string }[];
}

const POLL_MS = 3000;
const ACK_TEXT = {
  over_budget: "I understand this is over my budget.",
  high_value: "I understand this order is over ₹2,000.",
} as const;

/** Live group order: everyone's lines and subtotals; the host reviews and places. */
export function GroupApp({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [g, setG] = useState<GroupState | null>(null);
  const [menu, setMenu] = useState<MenuDish[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [acks, setAcks] = useState<Set<string>>(new Set());
  const [askReplace, setAskReplace] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await api<GroupState>(`/api/groups/${groupId}`);
    if (r.ok) setG(r.data);
    else if (r.status === 404) setLost(true);
  }, [groupId]);

  // Live updates: poll while the tab is visible.
  useEffect(() => {
    let alive = true;
    const fetchState = () =>
      api<GroupState>(`/api/groups/${groupId}`).then((r) => {
        if (!alive) return;
        if (r.ok) setG(r.data);
        else if (r.status === 404) setLost(true);
      });
    void fetchState();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void fetchState();
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [groupId]);

  useEffect(() => {
    void api<{ dishes: MenuDish[] }>(`/api/groups/${groupId}/menu`).then((r) => {
      if (r.ok) setMenu(r.data.dishes);
    });
  }, [groupId]);

  const me = g?.people.find((p) => p.is_me);
  const myQty = useMemo(() => new Map(me?.items.map((i) => [i.dish_id, i.quantity]) ?? []), [me]);

  if (lost) {
    return (
      <div className="rounded-xl border bg-card p-6" role="alert">
        You&apos;re not part of this group (or it no longer exists). Ask the host for the link.
      </div>
    );
  }
  if (!g) return <p className="text-muted-foreground">Loading the group…</p>;

  const isHost = g.me.is_owner;
  const guestLocked = !isHost && (g.status !== "open" || g.expired);
  const canEdit = g.status !== "placed" && !guestLocked;
  const shareUrl =
    g.share_token && typeof window !== "undefined"
      ? `${window.location.origin}/group/${g.share_token}`
      : null;

  async function setQty(dishId: string, quantity: number, memberId?: string) {
    setBusy(true);
    setError(null);
    const r = await api<GroupState>(`/api/groups/${groupId}/items`, {
      method: "POST",
      body: { dish_id: dishId, quantity, ...(memberId ? { member_id: memberId } : {}) },
    });
    setBusy(false);
    if (r.ok) {
      setG(r.data);
      setPreview(null); // any change needs a fresh review
    } else setError(r.error.message);
  }

  async function lock(locked: boolean) {
    const r = await api<GroupState>(`/api/groups/${groupId}/lock`, {
      method: "POST",
      body: { locked },
    });
    if (r.ok) setG(r.data);
    else setError(r.error.message);
  }

  async function review(replace = false) {
    setBusy(true);
    setError(null);
    const r = await api<PreviewView>(`/api/groups/${groupId}/preview`, {
      method: "POST",
      body: replace ? { replace_cart: true } : {},
    });
    setBusy(false);
    setAskReplace(false);
    if (r.ok) {
      setPreview(r.data);
      setAcks(new Set());
    } else if (r.error.code === "CART_NOT_EMPTY") setAskReplace(true);
    else setError(r.error.message);
  }

  async function placeIt() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const r = await api<{ order_id: string }>(`/api/groups/${groupId}/place`, {
      method: "POST",
      body: { confirmation_id: preview.confirmation_id, acknowledgements: [...acks] },
    });
    setBusy(false);
    if (r.ok) return router.push(`/orders/${r.data.order_id}`);
    if (r.error.code === "CART_CHANGED") {
      setPreview(null);
      setError("Someone changed the group after your review. Review it again before placing.");
      void load();
    } else setError(r.error.message);
  }

  const missing = (preview?.required_acknowledgements ?? []).filter((a) => !acks.has(a));

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-fluid-h1 font-medium">{g.restaurant.name}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            <Users className="size-4" aria-hidden />
            {g.people.length} {g.people.length === 1 ? "person" : "people"} ·{" "}
            <span data-testid="group-status">
              {g.status === "placed"
                ? "Ordered"
                : g.status === "locked"
                  ? "Locked by the host"
                  : g.expired
                    ? "Link expired"
                    : "Open"}
            </span>
            {isHost ? " · you're the host" : ` · you're ${g.me.name}`}
          </p>
        </div>
        {isHost && g.status !== "placed" && (
          <div className="flex flex-wrap gap-2">
            {shareUrl && (
              <Button
                size="pill-sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareUrl);
                  setCopied(true);
                }}
                data-testid="copy-link"
                data-url={shareUrl}
              >
                <Copy aria-hidden /> {copied ? "Link copied" : "Copy invite link"}
              </Button>
            )}
            <Button
              size="pill-sm"
              variant="outline"
              onClick={() => void lock(g.status !== "locked")}
              aria-pressed={g.status === "locked"}
            >
              {g.status === "locked" ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
              {g.status === "locked" ? "Unlock" : "Lock group"}
            </Button>
          </div>
        )}
      </section>

      {g.status === "placed" && (
        <p role="status" className="rounded-xl border border-primary/40 bg-primary/5 px-4 py-3">
          The host placed this order.
          {isHost && g.order_id && (
            <>
              {" "}
              <a className="underline" href={`/orders/${g.order_id}`}>
                Track it
              </a>
            </>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="group-error">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section aria-labelledby="menu-h">
          <h2 id="menu-h" className="text-lg font-medium">
            Menu {!canEdit && <span className="text-sm text-muted-foreground">(read-only)</span>}
          </h2>
          {!menu ? (
            <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
          ) : (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="group-menu">
              {menu.map((d) => {
                const q = myQty.get(d.dish_id) ?? 0;
                return (
                  <li
                    key={d.dish_id}
                    data-dish={d.dish_id}
                    data-testid="group-dish"
                    className={`flex items-start gap-3 rounded-xl border bg-card px-3 py-3 ${d.allowed ? "" : "opacity-70"}`}
                  >
                    <VegMark type={d.veg_type} className="mt-1" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{d.name}</p>
                      <p className="num text-sm text-muted-foreground">{rupees(d.price_rupees)}</p>
                      {!d.allowed && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {d.blocked_reasons.map((b) => b.message).join("; ")}
                        </p>
                      )}
                    </div>
                    {d.allowed && canEdit && (
                      <div className="shrink-0">
                        {q > 0 ? (
                          <QuantityStepper
                            name={d.name}
                            quantity={q}
                            disabled={busy}
                            onChange={(n) => void setQty(d.dish_id, n)}
                          />
                        ) : (
                          <Button
                            size="pill-sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void setQty(d.dish_id, 1)}
                            aria-label={`Add ${d.name}`}
                          >
                            Add
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside aria-labelledby="everyone-h" className="h-fit space-y-4">
          <h2 id="everyone-h" className="text-lg font-medium">
            Everyone&apos;s order
          </h2>
          <ul className="space-y-3" data-testid="people">
            {g.people.map((p) => (
              <li
                key={p.member_id}
                className="rounded-xl border bg-card px-4 py-3"
                data-testid="person"
                data-name={p.name}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium">
                    {p.name}
                    {p.is_me && <span className="text-muted-foreground"> (you)</span>}
                  </p>
                  <p className="num text-sm" data-testid="person-subtotal">
                    {rupees(p.subtotal_rupees)}
                  </p>
                </div>
                {p.diet && (
                  <p className="text-xs text-muted-foreground">
                    {p.diet}
                    {p.allergens.length > 0 && ` · no ${p.allergens.join(", ").replace("_", " ")}`}
                  </p>
                )}
                {p.items.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">Nothing yet</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-sm">
                    {p.items.map((i) => (
                      <li key={i.dish_id} className="flex items-center justify-between gap-2">
                        <span>
                          {i.quantity}× {i.name}
                        </span>
                        {isHost && !p.is_me && g.status !== "placed" ? (
                          <button
                            type="button"
                            className="text-xs text-destructive underline"
                            disabled={busy}
                            onClick={() => void setQty(i.dish_id, 0, p.member_id)}
                            aria-label={`Remove ${i.name} from ${p.name}'s order`}
                          >
                            Remove
                          </button>
                        ) : (
                          <span className="num text-muted-foreground">{rupees(i.line_rupees)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="rounded-xl border bg-card px-4 py-3 text-sm">
            <div className="flex justify-between font-medium">
              <span>Food subtotal</span>
              <span className="num" data-testid="group-subtotal">
                {rupees(g.subtotal_rupees)}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              ₹20 delivery and 5% GST are added when the host reviews the order.
            </p>
          </div>

          {isHost && g.status !== "placed" && (
            <div className="space-y-3">
              {!preview ? (
                <Button
                  size="pill"
                  className="w-full"
                  disabled={busy || g.item_count === 0}
                  onClick={() => void review()}
                >
                  Review order
                </Button>
              ) : (
                <div className="rounded-xl border bg-card p-4 text-sm" data-testid="group-preview">
                  <p className="font-medium">Check before placing</p>
                  <ul className="mt-2 space-y-0.5">
                    {preview.items.map((i) => (
                      <li key={i.dish_id} className="flex justify-between">
                        <span>
                          {i.quantity}× {i.name}
                        </span>
                        <span className="num">{rupees(i.line_total_rupees)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="num mt-2 flex justify-between border-t pt-2 font-medium">
                    <span>Total</span>
                    <span>{rupees(preview.total_rupees)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">About {preview.eta_min} min</p>
                  {preview.required_acknowledgements.length > 0 && (
                    <div className="mt-3 space-y-2" data-testid="group-acks">
                      {preview.required_acknowledgements.map((a) => (
                        <label key={a} className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={acks.has(a)}
                            onChange={(e) =>
                              setAcks((s) => {
                                const n = new Set(s);
                                if (e.target.checked) n.add(a);
                                else n.delete(a);
                                return n;
                              })
                            }
                          />
                          {a === "over_budget"
                            ? `${ACK_TEXT.over_budget} (₹${preview.budget_rupees})`
                            : ACK_TEXT.high_value}
                        </label>
                      ))}
                    </div>
                  )}
                  <Button
                    size="pill"
                    className="mt-3 w-full"
                    disabled={busy || missing.length > 0}
                    onClick={() => void placeIt()}
                  >
                    Place order · {rupees(preview.total_rupees)}
                  </Button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={askReplace}
        onOpenChange={setAskReplace}
        title="Use the group order as your cart?"
        description="Your own cart has other items. Reviewing the group order replaces them. Nothing is ordered until you confirm."
        confirmLabel="Replace my cart"
        busy={busy}
        onConfirm={() => void review(true)}
      />
    </div>
  );
}
