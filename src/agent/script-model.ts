import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { isAffirmative } from "./affirm";

/**
 * A deterministic stand-in for the LLM, for tests and the local browser test
 * only (LLM_PROVIDER=script, refused in production). It is not an agent: it
 * maps tiny commands in the user's message to one MCP tool call, then echoes
 * the tool result. That is enough to drive the real tools, the place_order
 * gate and the UI end-to-end without an API key.
 *
 *   search <text>      → search_restaurants { dish_query }
 *   add [n] <dish_id>  → add_to_cart
 *   set <dish_id> <n>  → update_cart_item
 *   clear | cart       → clear_cart | view_cart
 *   preview            → preview_order
 *   <affirmative>      → place_order with the latest preview's confirmation_id
 *   place <id>         → place_order with an explicit id (to probe the gate)
 *   track | cancel <id>
 *   ask                → replies with a question (no tool)
 *
 * Several commands separated by ";" run one per step in the same turn.
 * Two flags shape the final reply (for UI tests of the status line and fallback):
 *   slow    → waits 1.5 s before the final reply
 *   silent  → ends the turn with no reply text at all (like a model that returns nothing)
 */

type Prompt = LanguageModelV4CallOptions["prompt"];
type Call = { toolName: string; input: Record<string, unknown> };

function lastUserText(prompt: Prompt): string {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role === "user") {
      return m.content
        .filter((p) => p.type === "text")
        .map((p) => (p as { text: string }).text)
        .join(" ")
        .trim();
    }
  }
  return "";
}

function resultText(output: unknown): string {
  const o = output as { type?: string; value?: unknown };
  if (o?.type === "content" && Array.isArray(o.value)) {
    return o.value.map((p: { text?: string }) => p.text ?? "").join("\n");
  }
  return typeof o?.value === "string" ? o.value : JSON.stringify(o?.value ?? null);
}

function latestConfirmationId(prompt: Prompt): string | undefined {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role !== "tool") continue;
    for (const part of m.content) {
      if (part.type !== "tool-result" || part.toolName !== "preview_order") continue;
      if ((part.output as { type: string }).type.startsWith("error")) continue;
      try {
        const id = (JSON.parse(resultText(part.output)) as { confirmation_id?: unknown })
          .confirmation_id;
        if (typeof id === "string") return id;
      } catch {
        // not JSON: ignore
      }
    }
  }
  return undefined;
}

/** Tool calls the model already made since the user's latest message. */
function callsSinceUser(prompt: Prompt): number {
  let n = 0;
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role === "user") break;
    if (m.role === "assistant") n += m.content.filter((p) => p.type === "tool-call").length;
  }
  return n;
}

function decide(prompt: Prompt, text: string): Call | string {
  const [cmd = "", ...rest] = text.split(/\s+/);
  const c = cmd.toLowerCase();
  if (c === "search")
    return { toolName: "search_restaurants", input: { dish_query: rest.join(" ") } };
  if (c === "add") {
    const [a, b] = rest;
    return b
      ? { toolName: "add_to_cart", input: { dish_id: b, quantity: Number(a) } }
      : { toolName: "add_to_cart", input: { dish_id: a ?? "" } };
  }
  if (c === "set") {
    return {
      toolName: "update_cart_item",
      input: { dish_id: rest[0] ?? "", quantity: Number(rest[1]) },
    };
  }
  if (c === "clear") return { toolName: "clear_cart", input: {} };
  if (c === "cart") return { toolName: "view_cart", input: {} };
  if (c === "preview") return { toolName: "preview_order", input: {} };
  if (c === "track") return { toolName: "track_order", input: {} };
  if (c === "cancel") return { toolName: "cancel_order", input: { order_id: rest[0] ?? "" } };
  if (c === "place") return { toolName: "place_order", input: { confirmation_id: rest[0] ?? "" } };
  if (isAffirmative(text)) {
    const id = latestConfirmationId(prompt);
    return id
      ? { toolName: "place_order", input: { confirmation_id: id } }
      : "There's nothing to confirm yet.";
  }
  if (c === "ask") return "What would you like to eat?";
  return "I can help you order food. (scripted test model)";
}

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

function textParts(text: string): LanguageModelV4StreamPart[] {
  return [
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
    { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
  ] as LanguageModelV4StreamPart[];
}

let seq = 0;

export function scriptModel() {
  return new MockLanguageModelV4({
    provider: "script",
    modelId: "script",
    doStream: async ({ prompt, toolChoice }) => {
      const last = prompt[prompt.length - 1];
      // "a; b; c" runs one command per step, then the result of the last is echoed.
      const all = lastUserText(prompt)
        .split(";")
        .map((c) => c.trim())
        .filter(Boolean);
      const silent = all.includes("silent");
      const slow = all.includes("slow");
      const commands = all.filter((c) => c !== "silent" && c !== "slow");
      const done = callsSinceUser(prompt);
      let parts: LanguageModelV4StreamPart[];
      if (toolChoice?.type === "none") {
        // Like a real model: tools are off for this step, so it can only answer in text.
        parts = textParts(`Stopped after ${done} tool calls.`);
      } else if (last?.role === "tool" && done >= commands.length) {
        // Last step: report what the tool said.
        const r = last.content.find((p) => p.type === "tool-result");
        parts = silent
          ? ([
              { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
            ] as LanguageModelV4StreamPart[])
          : textParts(r ? `${r.toolName}: ${resultText(r.output)}` : "Done.");
        if (slow) await new Promise((res) => setTimeout(res, 1500));
      } else {
        const d = decide(prompt, commands[done] ?? "");
        parts =
          typeof d === "string"
            ? textParts(d)
            : ([
                {
                  type: "tool-call",
                  toolCallId: `call_${++seq}`,
                  toolName: d.toolName,
                  input: JSON.stringify(d.input),
                },
                {
                  type: "finish",
                  usage,
                  finishReason: { unified: "tool-calls", raw: "tool_calls" },
                },
              ] as LanguageModelV4StreamPart[]);
      }
      return {
        stream: new ReadableStream({
          start(ctrl) {
            for (const p of parts) ctrl.enqueue(p);
            ctrl.close();
          },
        }),
      };
    },
  });
}
