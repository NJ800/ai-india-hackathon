"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ShieldCheck } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../api";
import { useSession } from "../app/session";
import { CartPanel } from "./cart-panel";
import { OrderCard } from "./order-card";
import { PreviewNotice, ToolCall, toolData, type ToolPart } from "./tool-trace";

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

/** Render **bold** in model text without ever injecting HTML. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*]+\*\*)/g)
        .map((s, i) =>
          s.startsWith("**") && s.endsWith("**") ? (
            <strong key={i}>{s.slice(2, -2)}</strong>
          ) : (
            <Fragment key={i}>{s}</Fragment>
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
  const { refreshCart } = useSession();
  const [input, setInput] = useState("");
  const [usual, setUsual] = useState<Usual | null>(null);
  const [manualRefresh, setManualRefresh] = useState(0);
  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const busy = status === "submitted" || status === "streaming";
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
            Orders only after you see a preview and say yes. Each tool call is shown under the
            reply.
          </p>
        </header>

        <div
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4"
          aria-live="polite"
          data-testid="messages"
        >
          {messages.length === 0 && (
            <div className="space-y-3 text-sm text-muted-foreground">
              <p className="font-heading text-xl text-foreground">What would you like to eat?</p>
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
                    return (
                      <p key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {m.role === "assistant" ? <Inline text={p.text} /> : p.text}
                      </p>
                    );
                  }
                  if (p.type === "dynamic-tool") {
                    return (
                      <Fragment key={i}>
                        <ToolCall part={p as unknown as ToolPart} />
                        <PreviewNotice part={p as unknown as ToolPart} />
                      </Fragment>
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          ))}
          {status === "submitted" && (
            <p className="text-sm text-muted-foreground" role="status">
              Genie is thinking…
            </p>
          )}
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
          className="flex gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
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
        </form>
      </section>

      <aside className="space-y-4">
        <CartPanel />
        <OrderCard orderId={orderId} onChange={() => setManualRefresh((n) => n + 1)} />
      </aside>
    </div>
  );
}
