"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  ArrowDown,
  ArrowUp,
  Mic,
  MicOff,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Square,
  WifiOff,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api, rupees, type OrderSummary } from "../api";
import { allergenLabel, DIET_LABEL } from "../app/format";
import { formatRupeesInText } from "./money-text";
import { useSession } from "../app/session";
import { useSuggestions } from "../app/suggestions";
import { useAddToCart } from "../app/add-to-cart";
import { DishCard } from "../app/dish-card";
import { SteelPlates } from "../app/steel-plates";
import { TiffinMark, type TiffinState } from "../app/tiffin-mark";
import { stripDishes } from "./dish-strip";
import { followUps, replyOptions } from "./options";
import { GenieWelcome } from "./welcome";
import { CartPanel } from "./cart-panel";
import { inlineTokens } from "./inline";
import { speak, stopSpeaking, useVoiceInput, useVoiceSupport } from "./use-voice";
import { shouldAutoSend, suggestedVoiceLang, VOICE_LANGS, type VoiceLang } from "./voice";
import { OrderCard } from "./order-card";
import { pickPanelOrder } from "./panel-order";
import { MobileCartBar, useIsMobile } from "./mobile-cart-bar";
import { usePaymentsConfig } from "../app/payments";
import {
  afterStepLabel,
  doneLabel,
  hasReplyText,
  isRunning,
  nameIndex,
  runningLabel,
  stepStatus,
} from "./steps";
import { ConfirmCard, type CardFacts, type PreviewData } from "./confirm-card";
import {
  StepNote,
  StepsDisclosure,
  ThinkingStatus,
  toolData,
  type StepTimes,
  type ToolPart,
} from "./tool-trace";

const CART_TOOLS = new Set([
  "add_to_cart",
  "update_cart_item",
  "clear_cart",
  "view_cart",
  "place_order",
]);
const ORDER_TOOLS = new Set(["place_order", "track_order", "cancel_order"]);

const EXAMPLES = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "What desserts can I get under ₹150?",
];

/** Opened by the shell's profile sheet (app-shell.tsx listens for it). */
export const EDIT_PROFILE_EVENT = "twiggy:edit-profile";

interface Usual {
  restaurant_name: string;
  items: { name: string; quantity: number }[];
}

/** No stream activity for this long while busy → stop and offer Retry. */
export const STALL_MS = 45_000;

const userText = (m: UIMessage) =>
  m.parts
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join(" ");

const toolParts = (m: UIMessage) =>
  m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];

/** The error code of a failed tool call, if it has one. */
function placeCode(p: ToolPart): string | null {
  const out = (p as { output?: { isError?: boolean; content?: { text?: string }[] } }).output;
  if (!out?.isError) return null;
  try {
    return (JSON.parse(out.content?.[0]?.text ?? "") as { code?: string }).code ?? null;
  } catch {
    return null;
  }
}

/** Did this reply place an order, maybe place one (a call that never returned), or not? */
function orderOutcome(m: UIMessage | undefined): "placed" | "unknown" | "none" {
  if (!m || m.role !== "assistant") return "none";
  const calls = toolParts(m).filter((p) => p.toolName === "place_order");
  if (calls.some((p) => toolData(p) !== null)) return "placed";
  if (calls.some((p) => p.state !== "output-available" && p.state !== "output-error")) {
    return "unknown";
  }
  return "none";
}

const ORDER_OUTCOME_TEXT = {
  placed: "Your order was placed: see the order card.",
  unknown: "Your order may have been placed: check Orders before trying again.",
  none: "Nothing was ordered.",
} as const;

/** Render bullets, **bold** and *italic* in model text without ever injecting HTML. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineTokens(formatRupeesInText(text)).map((t, i) =>
        t.kind === "strong" ? (
          <strong key={i}>{t.text}</strong>
        ) : t.kind === "em" ? (
          <em key={i}>{t.text}</em>
        ) : (
          <Fragment key={i}>{t.text}</Fragment>
        ),
      )}
    </>
  );
}

/** useChat errors carry the response body; show its `message` when it is our JSON error. */
function errorText(e: Error): string {
  try {
    const j = JSON.parse(e.message) as { message?: string };
    if (j.message) return formatRupeesInText(j.message);
  } catch {
    // not JSON
  }
  return e.message || "Something went wrong.";
}

export function GenieApp() {
  const { refreshCart, profile, cart } = useSession();
  const [input, setInput] = useState("");
  const [usual, setUsual] = useState<Usual | null>(null);
  const suggestions = useSuggestions();
  const [manualRefresh, setManualRefresh] = useState(0);
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const busy = status === "submitted" || status === "streaming";
  const names = useMemo(() => nameIndex(messages.flatMap(toolParts)), [messages]);
  const last = messages.at(-1);

  // The status line: what Genie is doing right now, in words. It fades once reply text streams.
  const thinking = useMemo(() => {
    if (!busy) return null;
    if (!last || last.role !== "assistant") return { label: "Thinking…", fading: false };
    const tail = last.parts.at(-1);
    const fading = tail?.type === "text" && tail.text.trim().length > 0;
    const tools = toolParts(last);
    const runningTool = [...tools].reverse().find(isRunning);
    if (runningTool) {
      return { label: runningLabel(runningTool, names, { diet: profile.diet }), fading };
    }
    const lastTool = tools.at(-1);
    return { label: lastTool ? afterStepLabel(lastTool, names) : "Thinking…", fading };
  }, [busy, last, names, profile.diet]);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const [newReply, setNewReply] = useState(false);
  // "Stopped. Your cart stays as it is." after the user presses Stop.
  const [stopped, setStopped] = useState(false);

  // Seconds since this turn started, for the status line (shown after 2 s).
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      clearInterval(t);
      setSeconds(0);
    };
  }, [busy]);
  // The real steps of the turn in progress, as they start, run and finish. Never invented.
  const liveSteps =
    busy && last?.role === "assistant"
      ? toolParts(last).map((p) => ({
          id: p.toolCallId,
          label: isRunning(p)
            ? runningLabel(p, names, { diet: profile.diet })
            : doneLabel(p, names, { diet: profile.diet }),
          status: stepStatus(p),
        }))
      : [];

  // Offline: say so, keep what was typed, and hold Send until the connection is back.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const { add: addDish, pending: addingDish, dialog: addDialog } = useAddToCart();

  // Watchdog: a turn that streams nothing for STALL_MS is stopped, so the
  // spinner never runs forever. Every new chunk (messages change) resets it.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => {
      setStalled(true);
      void stop();
    }, STALL_MS);
    return () => clearTimeout(t);
  }, [busy, messages, stop]);

  // What the turn that failed did about ordering, so the error can say so plainly.
  const failedTurnOrder = useMemo(() => orderOutcome(last), [last]);

  function retry() {
    setStalled(false);
    setStopped(false);
    clearError();
    void regenerate();
  }

  // The one order summary that gets the payment choice: the newest successful
  // preview with no successful place_order after it.
  const openPreview = useMemo(() => {
    for (let mi = messages.length - 1; mi >= 0; mi--) {
      const parts = messages[mi]!.parts;
      for (let pi = parts.length - 1; pi >= 0; pi--) {
        const p = parts[pi]!;
        if (p.type !== "dynamic-tool") continue;
        const t = p as unknown as ToolPart;
        if (t.toolName === "place_order" && toolData(t)) return null;
        // After an over-budget / ₹2,000 warning the OK must be typed (a plain yes),
        // so the one-tap COD button goes away.
        if (t.toolName === "place_order" && placeCode(t) === "SECOND_CONFIRMATION_REQUIRED") {
          return null;
        }
        if (t.toolName === "preview_order" && toolData(t)) return `${messages[mi]!.id}:${pi}`;
      }
    }
    return null;
  }, [messages]);

  // Facts about each summary, from what happened after it (BRIEF §5 confirm card states).
  const previewFacts = useMemo(() => {
    const flat: { mi: number; part: ToolPart | null }[] = [];
    messages.forEach((m, mi) => {
      if (m.role === "user") flat.push({ mi, part: null });
      else toolParts(m).forEach((part) => flat.push({ mi, part }));
    });
    const facts = new Map<string, Omit<CardFacts, "expired" | "busy">>();
    flat.forEach((f, idx) => {
      if (!f.part || f.part.toolName !== "preview_order") return;
      const d = toolData<PreviewData>(f.part);
      if (!d) return;
      const tools = flat
        .slice(idx + 1)
        .map((a) => a.part)
        .filter((t): t is ToolPart => t !== null);
      const newer = tools.some((t) => t.toolName === "preview_order" && toolData(t));
      const placed = tools.some(
        (t) =>
          t.toolName === "place_order" &&
          toolData(t) !== null &&
          (t.input as { confirmation_id?: string } | undefined)?.confirmation_id ===
            d.confirmation_id,
      );
      const cartChanged = tools.some(
        (t) =>
          ["add_to_cart", "update_cart_item", "clear_cart"].includes(t.toolName) &&
          toolData(t) !== null,
      );
      const secondAsked = tools.some(
        (t) => t.toolName === "place_order" && placeCode(t) === "SECOND_CONFIRMATION_REQUIRED",
      );
      const userAfter = messages.slice(f.mi + 1).some((m) => m.role === "user");
      facts.set(f.part.toolCallId, {
        acks: (d.required_acknowledgements ?? []).length,
        placed,
        newer,
        cartChanged,
        secondAsked,
        active: !newer && !placed && !userAfter,
      });
    });
    return facts;
  }, [messages]);
  const hindi =
    suggestedVoiceLang(messages.filter((x) => x.role === "user").map(userText)) === "hi-IN";

  useEffect(() => {
    void api<{ usual: Usual | null }>("/api/orders/usual").then((r) => {
      if (r.ok) setUsual(r.data.usual);
    });
  }, []);

  // Follow new text only when the reader is already near the bottom (80 px);
  // otherwise offer a "New reply" pill instead of yanking the page (BRIEF §5).
  useEffect(() => {
    if (messages.length === 0) return;
    if (nearBottom.current || last?.role === "user") {
      endRef.current?.scrollIntoView({ block: "end" });
      setNewReply(false);
    } else {
      setNewReply(true);
    }
  }, [messages, last?.role]);
  // Layout changes (the cart bar appearing, a card growing, the keyboard) must not
  // unpin a reader who was at the bottom: keep them there when sizes change.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // The welcome (no messages yet) reads from the top; only a conversation stays pinned.
    if (messages.length === 0) return;
    const ro = new ResizeObserver(() => {
      if (nearBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [messages.length]);
  // Only the reader scrolling UP unpins the chat. The browser also moves
  // scrollTop on its own (scroll anchoring, a status line disappearing, the cart
  // bar changing the height), so an upward move counts only within a second of
  // real input: wheel, touch, a key, or a press on the scrollbar.
  const lastTop = useRef(0);
  const lastUserInput = useRef(0);
  function onUserInput() {
    lastUserInput.current = Date.now();
  }
  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const movedUp = el.scrollTop < lastTop.current - 1;
    lastTop.current = el.scrollTop;
    if (near) {
      nearBottom.current = true;
      setNewReply(false);
    } else if (movedUp && Date.now() - lastUserInput.current < 1000) {
      nearBottom.current = false;
    }
  }

  // Grow the box from 1 to 5 lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  /** A chip fills the box; the user still decides to send it. */
  function fill(text: string) {
    setInput(text);
    inputRef.current?.focus();
  }

  // Live cart: bump a version whenever a cart-changing tool finishes.
  const cartVersion = useMemo(
    () =>
      manualRefresh +
      messages
        .flatMap(toolParts)
        .filter((p) => CART_TOOLS.has(p.toolName) && p.state === "output-available").length,
    [messages, manualRefresh],
  );

  // The nav's cart count and the cart panel share one cart: refresh it when Genie changes it.
  useEffect(() => {
    if (cartVersion > 0) refreshCart();
  }, [cartVersion, refreshCart]);

  // Latest order mentioned by a successful order tool.
  const touchedOrderId = useMemo(() => {
    const parts = messages.flatMap(toolParts).filter((p) => ORDER_TOOLS.has(p.toolName));
    for (let i = parts.length - 1; i >= 0; i--) {
      const d = toolData<{ order_id?: string }>(parts[i]!);
      if (d?.order_id) return d.order_id;
    }
    return null;
  }, [messages]);
  // Finished order tools: a cancel keeps the same order id, so this (not the id) refreshes the list.
  const orderToolsDone = useMemo(
    () =>
      messages
        .flatMap(toolParts)
        .filter((p) => ORDER_TOOLS.has(p.toolName) && p.state === "output-available").length,
    [messages],
  );
  // The panel tracks an active order first (pickPanelOrder), so it needs the user's recent orders.
  const [recentOrders, setRecentOrders] = useState<OrderSummary[]>([]);
  useEffect(() => {
    let live = true;
    void api<{ orders: OrderSummary[] }>("/api/orders/history?limit=10").then((r) => {
      if (live && r.ok) setRecentOrders(r.data.orders);
    });
    return () => {
      live = false;
    };
  }, [orderToolsDone, manualRefresh]);
  const orderId = pickPanelOrder(touchedOrderId, recentOrders);

  function send(text: string) {
    const t = text.trim();
    if (!t || busy || offline) return;
    setStalled(false);
    setStopped(false);
    nearBottom.current = true;
    void sendMessage({ text: t });
    setInput("");
  }

  const payments = usePaymentsConfig();
  const mobile = useIsMobile();

  // ---- Voice (B2): mic in, speech out. Both off until the user turns them on. ----
  const support = useVoiceSupport();
  // Follows the chat language (hi-IN for Hinglish/Hindi) until the user picks one.
  const [pickedVoiceLang, setVoiceLang] = useState<VoiceLang | null>(null);
  const voiceLang = useMemo(
    () =>
      pickedVoiceLang ??
      suggestedVoiceLang(messages.filter((m) => m.role === "user").map(userText)),
    [pickedVoiceLang, messages],
  );
  const [readAloud, setReadAloud] = useState(false);
  const [autoSend, setAutoSend] = useState(false);

  // The latest order summary needs an over-budget / over-₹2,000 OK and nothing was placed since.
  const pendingAck = useMemo(() => {
    const parts = messages.flatMap(toolParts);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]!;
      if (p.toolName === "place_order" && toolData(p)) return false;
      if (p.toolName === "preview_order") {
        const d = toolData<{ required_acknowledgements?: string[] }>(p);
        if (d) return (d.required_acknowledgements ?? []).length > 0;
      }
    }
    return false;
  }, [messages]);

  const voice = useVoiceInput({
    lang: voiceLang,
    onFinal: (text) => {
      if (!busy && shouldAutoSend(text, { autoSend, pendingAcknowledgement: pendingAck })) {
        send(text);
      } else {
        // Into the box to edit and send; a spoken yes for an over-limit order needs this tap.
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
      }
    },
  });

  // Esc stops listening.
  const { listening, stop: stopVoice } = voice;
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopVoice();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listening, stopVoice]);

  // Screen readers hear the step labels (status line), then the finished reply once.
  const announce =
    status === "ready" && last?.role === "assistant"
      ? formatRupeesInText(
          last.parts
            .filter((p) => p.type === "text")
            .map((p) => (p as { text: string }).text)
            .join(" ")
            .slice(0, 600),
        )
      : "";

  // The rules every search and order follows, from the real profile.
  const rules = [
    DIET_LABEL[profile.diet] ?? profile.diet,
    profile.allergens.length ? `no ${profile.allergens.map(allergenLabel).join(", ")}` : null,
    `up to ${rupees(profile.budget)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const lastText =
    last?.role === "assistant" ? last.parts.findLastIndex((p) => p.type === "text") : -1;
  // Tappable choices: the numbered options in Genie's latest reply (sent as "Option N").
  const options =
    !busy && last?.role === "assistant"
      ? replyOptions(
          last.parts
            .filter((p) => p.type === "text")
            .map((p) => (p as { text: string }).text)
            .join("\n"),
        )
      : [];
  const lastTools = last?.role === "assistant" ? toolParts(last) : [];
  const chips =
    messages.length === 0
      ? [
          ...(usual
            ? [
                `Order my usual: ${usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} from ${usual.restaurant_name}`,
              ]
            : []),
          ...EXAMPLES,
        ]
      : busy
        ? []
        : followUps({
            openPreview: openPreview !== null,
            placed: lastTools.some((p) => p.toolName === "place_order" && toolData(p) !== null),
            listed: options.length > 0,
          });
  // Genie's mark follows what is really happening.
  const tiffin: TiffinState = voice.listening
    ? "listening"
    : busy
      ? "working"
      : last?.role === "assistant" && status === "ready"
        ? "done"
        : "idle";

  // Read each finished reply aloud (text only, never the trace) when turned on.
  const prevStatus = useRef(status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (!readAloud || was !== "streaming" || status !== "ready") return;
    const reply = messages.at(-1);
    if (reply?.role !== "assistant") return;
    const text = reply.parts
      .filter((p) => p.type === "text")
      .map((p) => (p as { text: string }).text)
      .join("\n");
    speak(text, voiceLang);
  }, [status, readAloud, messages, voiceLang]);
  useEffect(() => {
    if (!readAloud) stopSpeaking();
  }, [readAloud]);

  return (
    <div className="grid grid-cols-1 gap-6 min-[860px]:grid-cols-[1fr_340px]">
      <section
        aria-labelledby="genie-h"
        className="flex h-[calc(100dvh-11rem)] min-h-[28rem] min-w-0 flex-col overflow-hidden rounded-[20px] bg-surface-2"
      >
        <header className="relative isolate flex items-center gap-3 overflow-hidden bg-linear-[115deg] from-maroon to-maroon-deep px-4 py-3 text-maroon-ink sm:px-5">
          <SteelPlates onBand className="-z-10" />
          <TiffinMark state={tiffin} className="size-11 shrink-0 text-maroon-ink" />
          <div className="min-w-0">
            <h1 id="genie-h" className="font-heading text-2xl leading-tight font-[750]">
              Genie
            </h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-maroon-ink/90">
              <ShieldCheck className="size-3.5" aria-hidden />
              Nothing is ordered until you confirm.
            </p>
          </div>
        </header>

        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            onScroll={onScroll}
            onWheel={onUserInput}
            onTouchMove={onUserInput}
            onKeyDown={onUserInput}
            onPointerDown={onUserInput}
            className="h-full space-y-4 overflow-y-auto px-5 py-5"
            data-testid="messages"
          >
            {messages.length === 0 && (
              <div className="pt-1">
                <GenieWelcome data={suggestions} city={profile.city} onFill={fill} />
              </div>
            )}

            <div className="space-y-[14px]">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn("enter-rise", m.role === "user" && "flex justify-end")}
                  data-testid={`msg-${m.role}`}
                >
                  <div
                    className={
                      m.role === "user"
                        ? "max-w-[85%] rounded-[18px] rounded-br-[5px] bg-primary-soft px-4 py-2 text-[15px] leading-[22px]"
                        : "max-w-[66ch] text-[15px] leading-[22px]"
                    }
                  >
                    {m.parts.map((p, i) => {
                      if (p.type === "text") {
                        if (!p.text.trim()) return null;
                        return (
                          <p
                            key={i}
                            className={cn(
                              "whitespace-pre-wrap [overflow-wrap:anywhere]",
                              busy && m.id === last?.id && i === lastText && "streaming-caret",
                            )}
                          >
                            {m.role === "assistant" ? <Inline text={p.text} /> : p.text}
                          </p>
                        );
                      }
                      if (p.type === "dynamic-tool") {
                        return (
                          <Fragment key={i}>
                            <StepNote part={p as unknown as ToolPart} names={names} />
                            {(() => {
                              const t = p as unknown as ToolPart;
                              if (t.toolName !== "search_restaurants") return null;
                              const out = toolData<{
                                restaurants?: never[];
                                total_matches?: number;
                              }>(t);
                              if (!out) return null;
                              const dishes = stripDishes(out);
                              if (dishes.length === 0) {
                                return (
                                  <p
                                    role="note"
                                    data-testid="no-results"
                                    className="my-2 max-w-md rounded-photo bg-surface-3/70 px-3.5 py-3 text-sm"
                                  >
                                    Nothing matched every rule. Try a wider price, a longer wait or
                                    another cuisine.
                                  </p>
                                );
                              }
                              return (
                                <ul
                                  aria-label="Dishes found"
                                  data-testid="dish-strip"
                                  className="scroll-rail -mx-1 my-2 flex gap-2.5 overflow-x-auto px-1 pb-1"
                                >
                                  {dishes.map((d) => (
                                    <li key={d.dish_id} className="w-[17.5rem] shrink-0">
                                      <DishCard
                                        dish={d}
                                        size="sm"
                                        adding={addingDish === d.dish_id}
                                        onAdd={(dish, from) => void addDish(dish, from)}
                                      />
                                    </li>
                                  ))}
                                </ul>
                              );
                            })()}
                            {(() => {
                              const t = p as unknown as ToolPart;
                              const f = previewFacts.get(t.toolCallId);
                              const d =
                                t.toolName === "preview_order" ? toolData<PreviewData>(t) : null;
                              if (!f || !d) return null;
                              return (
                                <ConfirmCard
                                  preview={d}
                                  facts={{ ...f, busy: busy && m.id === last?.id }}
                                  cart={cart}
                                  hindi={hindi}
                                  onlineEnabled={payments?.enabled === true}
                                  onSend={send}
                                  onChangeIt={() => inputRef.current?.focus()}
                                  onCartEdited={() => setManualRefresh((n) => n + 1)}
                                />
                              );
                            })()}
                          </Fragment>
                        );
                      }
                      return null;
                    })}
                    {m.role === "assistant" &&
                      !(busy && m.id === last?.id) &&
                      !(m.id === last?.id && (error || stalled || stopped)) &&
                      !hasReplyText(m.parts as { type: string; text?: string }[]) && (
                        <p
                          role="note"
                          data-testid="empty-reply"
                          className="text-sm text-muted-foreground"
                        >
                          I didn&apos;t finish writing a reply.{" "}
                          {ORDER_OUTCOME_TEXT[orderOutcome(m)]}{" "}
                          {m.id === last?.id && !busy && (
                            <button
                              type="button"
                              className="font-medium text-foreground underline underline-offset-2"
                              onClick={retry}
                            >
                              Retry
                            </button>
                          )}
                        </p>
                      )}
                    {m.role === "assistant" && !(busy && m.id === last?.id) && (
                      <StepsDisclosure
                        parts={toolParts(m)}
                        names={names}
                        diet={profile.diet}
                        times={(m.metadata as { steps?: StepTimes } | undefined)?.steps}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
            {options.length > 0 && (
              <div
                role="group"
                aria-label="Choose one"
                data-testid="reply-options"
                className="flex max-w-xl flex-col gap-1.5"
              >
                {options.map((o) => (
                  <button
                    key={o.n}
                    type="button"
                    onClick={() => send(o.send)}
                    className="flex min-h-11 items-center gap-3 rounded-[10px] bg-surface-3 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 font-heading font-[750]">
                      {o.n}
                    </span>
                    <span className="min-w-0">{formatRupeesInText(o.label)}</span>
                  </button>
                ))}
              </div>
            )}
            {thinking && (
              <ThinkingStatus
                label={thinking.label}
                fading={thinking.fading}
                steps={liveSteps}
                seconds={seconds}
              />
            )}
            {stopped && !busy && !error && !stalled && (
              <p className="text-sm text-muted-foreground" data-testid="stopped-note">
                Stopped. Your cart stays as it is.
              </p>
            )}
            {!busy && (error || stalled) && (
              <div
                role="alert"
                data-testid="chat-error"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/30 bg-danger-soft px-3 py-2 text-sm"
              >
                <p className="min-w-0 flex-1">
                  {stalled
                    ? "Genie stopped responding, so I cancelled that reply."
                    : errorText(error!)}{" "}
                  {ORDER_OUTCOME_TEXT[failedTurnOrder]}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-[10px]"
                    onClick={() => {
                      const mine = [...messages].reverse().find((m) => m.role === "user");
                      if (mine) fill(userText(mine));
                    }}
                  >
                    Edit message
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-[10px]"
                    onClick={retry}
                  >
                    <RotateCcw aria-hidden /> Retry
                  </Button>
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>
          {newReply && (
            <button
              type="button"
              className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-[0_8px_28px_rgb(33_26_30/.14)]"
              onClick={() => {
                nearBottom.current = true;
                setNewReply(false);
                endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
              }}
            >
              <ArrowDown className="size-3.5" aria-hidden /> New reply
            </button>
          )}
        </div>
        <p className="sr-only" aria-live="polite" data-testid="reply-announcer">
          {announce}
        </p>

        <form
          className="space-y-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (voice.listening) voice.stop();
            send(input);
          }}
        >
          {offline && (
            <p
              role="status"
              data-testid="offline-note"
              className="flex items-center gap-2 rounded-[10px] bg-warning-soft px-3 py-2 text-xs text-warning"
            >
              <WifiOff className="size-3.5 shrink-0" aria-hidden />
              You&apos;re offline. What you type stays here; send it when you&apos;re back online.
            </p>
          )}
          {(voice.listening || voice.error) && (
            <div
              aria-live="polite"
              data-testid="voice-status"
              className={cn(
                "flex items-center gap-2 text-xs",
                voice.error
                  ? "rounded-md bg-warning-soft px-2 py-1 text-warning"
                  : "text-muted-foreground",
              )}
            >
              <span className="min-w-0 flex-1">
                {voice.error ??
                  (voice.interim
                    ? `“${voice.interim}”`
                    : "Listening… speak now. Press Esc to stop.")}
              </span>
              {voice.offerOnDevice && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 rounded-full px-3 text-xs"
                  data-testid="voice-on-device"
                  onClick={() => void voice.switchToOnDevice()}
                >
                  Use on-device voice
                </Button>
              )}
              {voice.error && (
                <button
                  type="button"
                  className="rounded p-0.5 hover:bg-warning/10"
                  aria-label="Dismiss voice message"
                  onClick={voice.clearError}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
          )}
          {pendingAck && (
            <p className="text-xs text-muted-foreground" data-testid="tap-to-confirm">
              This order needs your OK on the total: confirm by typing or tapping Send, not by voice
              alone.
            </p>
          )}
          {mobile && (
            <MobileCartBar orderId={orderId} onChange={() => setManualRefresh((n) => n + 1)} />
          )}
          {chips.length > 0 && (
            <div
              className="flex flex-wrap gap-2 [@media(max-height:600px)]:hidden"
              data-testid="input-chips"
            >
              {chips.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => fill(c)}
                  className="min-h-9 max-w-full truncate rounded-full bg-surface-3 px-3 text-left text-sm text-foreground hover:bg-primary-soft pointer-coarse:min-h-11"
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          <div className="rounded-[16px] border border-input bg-surface-1 px-3 pt-2.5 pb-2 focus-within:ring-3 focus-within:ring-ring/40">
            <label htmlFor="genie-input" className="sr-only">
              Message Genie
            </label>
            <textarea
              id="genie-input"
              ref={inputRef}
              rows={1}
              className="block max-h-[120px] min-h-6 w-full resize-none bg-transparent text-base leading-6 outline-none placeholder:text-muted-foreground"
              placeholder="e.g. paneer under ₹250, no peanuts"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (voice.error) voice.clearError();
              }}
              onKeyDown={(e) => {
                // Enter sends; Shift+Enter is a new line; never send mid-composition (Hindi IME).
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (voice.listening) voice.stop();
                  send(input);
                }
              }}
              autoComplete="off"
              maxLength={1000}
            />
            <div className="mt-1.5 flex items-end gap-2">
              <button
                type="button"
                className="min-w-0 flex-1 text-left text-xs leading-5 text-muted-foreground hover:text-foreground"
                onClick={() => window.dispatchEvent(new Event(EDIT_PROFILE_EVENT))}
                data-testid="rules-line"
              >
                Always applied: {rules}
              </button>
              {input.length >= 900 && (
                <span className="num shrink-0 text-xs text-muted-foreground">
                  {input.length.toLocaleString("en-IN")} / 1,000
                </span>
              )}
              {/* actions slot: voice settings and voice input live here */}
              {(support.recognition || support.synthesis) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-10 shrink-0 rounded-full pointer-coarse:size-11"
                  aria-label="Voice settings"
                  aria-expanded={voiceSettingsOpen}
                  aria-controls="voice-settings"
                  onClick={() => setVoiceSettingsOpen((o) => !o)}
                >
                  <Settings2 aria-hidden />
                </Button>
              )}
              {support.recognition ? (
                <Button
                  type="button"
                  variant={voice.listening ? "default" : "ghost"}
                  size="icon"
                  className={cn(
                    "size-10 shrink-0 rounded-full",
                    voice.listening && "animate-pulse motion-reduce:animate-none",
                  )}
                  aria-pressed={voice.listening}
                  aria-label={voice.listening ? "Stop voice input" : "Speak your message"}
                  title={voice.listening ? "Stop (Esc)" : "Speak your message"}
                  onClick={() => (voice.listening ? voice.stop() : voice.start())}
                  disabled={busy && !voice.listening}
                >
                  {voice.listening ? <Square className="size-3.5 fill-current" /> : <Mic />}
                </Button>
              ) : (
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground/60"
                  title="Voice input isn't supported in this browser. Try Chrome or Edge."
                  data-testid="mic-unsupported"
                >
                  <MicOff className="size-4" aria-hidden />
                  <span className="sr-only">Voice input isn&apos;t supported in this browser</span>
                </span>
              )}
              {busy ? (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-10 shrink-0 rounded-full"
                  aria-label="Stop"
                  onClick={() => {
                    setStopped(true);
                    void stop();
                  }}
                >
                  <Square className="size-3.5 fill-current" aria-hidden />
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="icon"
                  className="size-10 shrink-0 rounded-full bg-action text-action-ink hover:bg-action/90 pointer-coarse:size-11"
                  aria-label="Send"
                  disabled={!input.trim() || offline}
                >
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>
          {(support.recognition || support.synthesis) && voiceSettingsOpen && (
            <fieldset
              id="voice-settings"
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] bg-surface-3/70 px-3 py-2 text-xs text-muted-foreground"
            >
              <legend className="sr-only">Voice settings</legend>
              {support.recognition && (
                <label className="inline-flex items-center gap-1.5">
                  Voice language
                  <select
                    className="h-7 rounded-md border bg-card px-1.5 text-xs text-foreground"
                    value={voiceLang}
                    onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
                  >
                    {VOICE_LANGS.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {support.recognition && (
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={autoSend}
                    onChange={(e) => setAutoSend(e.target.checked)}
                  />
                  Send when I stop speaking
                </label>
              )}
              {support.synthesis && (
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={readAloud}
                    onChange={(e) => setReadAloud(e.target.checked)}
                  />
                  Read replies aloud
                </label>
              )}
            </fieldset>
          )}
        </form>
      </section>

      {!mobile && (
        <aside className="space-y-4">
          <OrderCard orderId={orderId} onChange={() => setManualRefresh((n) => n + 1)} />
          <CartPanel />
        </aside>
      )}
      {addDialog}
    </div>
  );
}
