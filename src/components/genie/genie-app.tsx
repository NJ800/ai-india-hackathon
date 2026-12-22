"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Mic, MicOff, RotateCcw, ShieldCheck, Square, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { api } from "../api";
import { useSession } from "../app/session";
import { SuggestionChips, useSuggestions } from "../app/suggestions";
import { CartPanel } from "./cart-panel";
import { inlineTokens } from "./inline";
import { speak, stopSpeaking, useVoiceInput, useVoiceSupport } from "./use-voice";
import { shouldAutoSend, suggestedVoiceLang, VOICE_LANGS, type VoiceLang } from "./voice";
import { OrderCard } from "./order-card";
import { usePaymentsConfig } from "../app/payments";
import { afterStepLabel, hasReplyText, isRunning, nameIndex, runningLabel } from "./steps";
import {
  PaymentChoice,
  PreviewNotice,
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
  "Order a masala dosa",
  "What desserts can I get under ₹150?",
];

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
      {inlineTokens(text).map((t, i) =>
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
    if (j.message) return j.message;
  } catch {
    // not JSON
  }
  return e.message || "Something went wrong.";
}

export function GenieApp() {
  const { refreshCart, profile } = useSession();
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

  useEffect(() => {
    void api<{ usual: Usual | null }>("/api/orders/usual").then((r) => {
      if (r.ok) setUsual(r.data.usual);
    });
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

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
  const orderId = useMemo(() => {
    const parts = messages.flatMap(toolParts).filter((p) => ORDER_TOOLS.has(p.toolName));
    for (let i = parts.length - 1; i >= 0; i--) {
      const d = toolData<{ order_id?: string }>(parts[i]!);
      if (d?.order_id) return d.order_id;
    }
    return null;
  }, [messages]);

  function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    setStalled(false);
    void sendMessage({ text: t });
    setInput("");
  }

  const payments = usePaymentsConfig();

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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
      <section
        aria-labelledby="genie-h"
        className="flex h-[calc(100dvh-11rem)] min-h-[28rem] min-w-0 flex-col rounded-xl border bg-card"
      >
        <header className="border-b px-4 py-3">
          <h1 id="genie-h" className="text-2xl font-medium">
            Genie
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-success" aria-hidden />
            Orders only after you see a preview and say yes. Every reply shows how it was done.
          </p>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" data-testid="messages">
          {messages.length === 0 && (
            <div className="space-y-3 text-sm text-muted-foreground">
              <p className="font-heading text-xl text-foreground">What would you like to eat?</p>
              <SuggestionChips
                data={suggestions}
                onPick={(s) => send(`Suggest ${s.label.toLowerCase()} I can order right now`)}
              />
              <div className="flex flex-wrap gap-2">
                {usual && (
                  <button
                    type="button"
                    onClick={() =>
                      send(
                        `Order my usual: ${usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} from ${usual.restaurant_name}`,
                      )
                    }
                    className="rounded-full border border-primary/50 bg-primary/5 px-3 py-1.5 text-left text-foreground hover:bg-primary/10"
                  >
                    Your usual: {usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} ·{" "}
                    {usual.restaurant_name}
                  </button>
                )}
                {EXAMPLES.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => send(e)}
                    className="rounded-full border px-3 py-1.5 text-left text-foreground hover:bg-accent"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div aria-live="polite" className="space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={m.role === "user" ? "flex justify-end" : ""}
                data-testid={`msg-${m.role}`}
              >
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-4 py-2 text-sm"
                      : "max-w-full text-sm leading-relaxed"
                  }
                >
                  {m.parts.map((p, i) => {
                    if (p.type === "text") {
                      if (!p.text.trim()) return null;
                      return (
                        <p key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {m.role === "assistant" ? <Inline text={p.text} /> : p.text}
                        </p>
                      );
                    }
                    if (p.type === "dynamic-tool") {
                      return (
                        <Fragment key={i}>
                          <StepNote part={p as unknown as ToolPart} names={names} />
                          <PreviewNotice part={p as unknown as ToolPart} />
                        </Fragment>
                      );
                    }
                    return null;
                  })}
                  {openPreview?.startsWith(`${m.id}:`) && !(busy && m.id === last?.id) && (
                    <PaymentChoice
                      onCod={() =>
                        send(
                          suggestedVoiceLang(
                            messages.filter((x) => x.role === "user").map(userText),
                          ) === "hi-IN"
                            ? "Haan, cash on delivery"
                            : "Yes, cash on delivery",
                        )
                      }
                      onlineEnabled={payments?.enabled === true}
                      disabled={busy}
                    />
                  )}
                  {m.role === "assistant" &&
                    !(busy && m.id === last?.id) &&
                    !(m.id === last?.id && (error || stalled)) &&
                    !hasReplyText(m.parts as { type: string; text?: string }[]) && (
                      <p
                        role="note"
                        data-testid="empty-reply"
                        className="text-sm text-muted-foreground"
                      >
                        I didn&apos;t finish writing a reply. {ORDER_OUTCOME_TEXT[orderOutcome(m)]}{" "}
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
          {thinking && <ThinkingStatus label={thinking.label} fading={thinking.fading} />}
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
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 rounded-full"
                onClick={retry}
              >
                <RotateCcw aria-hidden /> Retry
              </Button>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="space-y-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (voice.listening) voice.stop();
            send(input);
          }}
        >
          {(voice.listening || voice.error) && (
            <div
              aria-live="polite"
              data-testid="voice-status"
              className={cn(
                "flex items-center gap-2 text-xs",
                voice.error
                  ? "rounded-md bg-amber-50 px-2 py-1 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                  : "text-muted-foreground",
              )}
            >
              <span className="min-w-0 flex-1">
                {voice.error ??
                  (voice.interim
                    ? `“${voice.interim}”`
                    : "Listening… speak now. Press Esc to stop.")}
              </span>
              {voice.error && (
                <button
                  type="button"
                  className="rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/40"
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
          <div className="flex gap-2">
            {support.recognition ? (
              <Button
                type="button"
                variant={voice.listening ? "default" : "outline"}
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
            <label htmlFor="genie-input" className="sr-only">
              Message Genie
            </label>
            <Input
              id="genie-input"
              className="h-10 flex-1"
              placeholder="e.g. paneer under ₹250, no peanuts"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (voice.error) voice.clearError();
              }}
              autoComplete="off"
              maxLength={1000}
            />
            {busy ? (
              <Button
                type="button"
                variant="outline"
                className="h-10 px-4"
                onClick={() => void stop()}
              >
                Stop
              </Button>
            ) : (
              <Button type="submit" className="h-10 px-5">
                Send
              </Button>
            )}
          </div>
          {(support.recognition || support.synthesis) && (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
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

      <aside className="space-y-4">
        <CartPanel />
        <OrderCard orderId={orderId} onChange={() => setManualRefresh((n) => n + 1)} />
      </aside>
    </div>
  );
}
