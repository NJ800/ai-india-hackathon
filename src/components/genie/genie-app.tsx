"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api, type Profile } from "../api";
import { CartPanel } from "./cart-panel";
import { OrderCard } from "./order-card";
import { ProfileCard } from "./profile-card";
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

export function GenieApp({ profile }: { profile: Profile }) {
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
    <div className="mx-auto grid min-h-screen max-w-6xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_320px]">
      <main className="flex min-h-[80vh] flex-col rounded-lg border border-neutral-200">
        <header className="border-b border-neutral-200 px-4 py-3">
          <h1 className="text-lg font-semibold">Genie</h1>
          <p className="text-xs text-neutral-500">
            Orders only after you see a preview and say yes. Tool calls are shown below each reply.
          </p>
        </header>

        <div
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4"
          aria-live="polite"
          data-testid="messages"
        >
          {messages.length === 0 && (
            <div className="space-y-3 text-sm text-neutral-600">
              <p>What would you like to eat?</p>
              <div className="flex flex-wrap gap-2">
                {usual && (
                  <button
                    type="button"
                    onClick={() =>
                      send(
                        `Order my usual: ${usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} from ${usual.restaurant_name}`,
                      )
                    }
                    className="rounded-full border border-orange-400 bg-orange-50 px-3 py-1 text-orange-800"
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
                    className="rounded-full border border-neutral-300 px-3 py-1 hover:bg-neutral-50"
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
                    ? "max-w-[80%] rounded-2xl bg-orange-600 px-4 py-2 text-sm text-white"
                    : "max-w-full text-sm"
                }
              >
                {m.parts.map((p, i) => {
                  if (p.type === "text") {
                    return (
                      <p key={i} className="whitespace-pre-wrap">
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
          {status === "submitted" && <p className="text-sm text-neutral-400">Genie is thinking…</p>}
          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorText(error)}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="flex gap-2 border-t border-neutral-200 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <label htmlFor="genie-input" className="sr-only">
            Message Genie
          </label>
          <input
            id="genie-input"
            className="flex-1 rounded-md border border-neutral-300 px-3 py-2 text-sm"
            placeholder="e.g. paneer under ₹250, no peanuts"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoComplete="off"
            maxLength={1000}
          />
          {busy ? (
            <button
              type="button"
              onClick={() => void stop()}
              className="rounded-md border border-neutral-300 px-4 text-sm"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              className="rounded-md bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700"
            >
              Send
            </button>
          )}
        </form>
      </main>

      <aside className="space-y-4">
        <CartPanel version={cartVersion} />
        <OrderCard orderId={orderId} onChange={() => setManualRefresh((n) => n + 1)} />
        <ProfileCard profile={profile} />
      </aside>
    </div>
  );
}
