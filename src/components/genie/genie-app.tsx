"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Mic, MicOff, ShieldCheck, Square } from "lucide-react";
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
import { shouldAutoSend, VOICE_LANGS, type VoiceLang } from "./voice";
import { OrderCard } from "./order-card";
import { usePaymentsConfig } from "../app/payments";
import { afterStepLabel, hasReplyText, isRunning, nameIndex, runningLabel } from "./steps";
import {
  PayOnlineHint,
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

const toolParts = (m: UIMessage) =>
  m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];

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
  const { messages, sendMessage, status, error, stop } = useChat({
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
    void sendMessage({ text: t });
    setInput("");
  }

  const payments = usePaymentsConfig();

  // ---- Voice (B2): mic in, speech out. Both off until the user turns them on. ----
  const support = useVoiceSupport();
  const [voiceLang, setVoiceLang] = useState<VoiceLang>("en-IN");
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
                          <PayOnlineHint
                            part={p as unknown as ToolPart}
                            enabled={payments?.enabled === true}
                          />
                        </Fragment>
                      );
                    }
                    return null;
                  })}
                  {m.role === "assistant" &&
                    !(busy && m.id === last?.id) &&
                    !hasReplyText(m.parts as { type: string; text?: string }[]) && (
                      <p
                        role="note"
                        data-testid="empty-reply"
                        className="text-sm text-muted-foreground"
                      >
                        I didn&apos;t finish writing a reply. You can see what I did below; please
                        ask again.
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
          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-danger-soft px-3 py-2 text-sm"
            >
              {errorText(error)}
            </p>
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
            <p
              aria-live="polite"
              data-testid="voice-status"
              className={cn("text-xs", voice.error ? "text-destructive" : "text-muted-foreground")}
            >
              {voice.error ??
                (voice.interim ? `“${voice.interim}”` : "Listening… speak now. Press Esc to stop.")}
            </p>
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
              onChange={(e) => setInput(e.target.value)}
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
