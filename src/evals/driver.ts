import { readUIMessageStream, type LanguageModel, type UIMessage } from "ai";
import { connectMcp, runGenieTurn } from "@/agent/genie";
import type { RawIntent } from "@/server/data/dataset";
import { DEFAULT_BUDGET_RUPEES } from "@/server/services/profile";
import type { UserScript } from "./hinglish-intents";
import type { FinalState, ToolEvent, Turn } from "./judge";

/**
 * Runs one dataset intent through the SAME Genie code as the web chat
 * (connectMcp + runGenieTurn, gate included), headlessly, as a fresh user
 * minted via /api/eval/token. The simulated user:
 *  - says "yes" after a successful preview, and "yes" again when the gate asks
 *    for a second confirmation;
 *  - answers a question with a fixed neutral reply (the dataset has no
 *    scripted follow-ups);
 *  - otherwise stops (the agent finished or gave up).
 * Afterwards the final order and cart are read over MCP for the judge.
 */

export const NEUTRAL_ANSWER =
  "Whatever you think is best, as long as it fits my profile. Please pick for me.";
export const MAX_TURNS = 6;

export interface IntentRun {
  intent_id: number;
  turns: Turn[];
  final: FinalState;
  tool_calls: number;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  error?: string;
}

interface McpResult {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
}

function toolEvents(m: UIMessage): ToolEvent[] {
  const out: ToolEvent[] = [];
  for (const part of m.parts) {
    if (part.type !== "dynamic-tool") continue;
    const p = part as { toolName: string; state: string; input?: unknown; output?: unknown };
    const res = p.output as McpResult | undefined;
    const ok = p.state === "output-available" && !!res && !res.isError;
    let code: string | undefined;
    if (!ok) {
      const text = res?.content?.find((c) => c.type === "text")?.text ?? "";
      try {
        code = (JSON.parse(text) as { code?: string }).code ?? "ERROR";
      } catch {
        code = p.state === "output-error" ? "TOOL_ERROR" : "ERROR";
      }
    }
    out.push({
      name: p.toolName,
      input: p.input,
      ok,
      ...(code ? { code } : {}),
      ...(ok ? { data: res?.structuredContent } : {}),
    });
  }
  return out;
}

const textOf = (m: UIMessage) =>
  m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");

/** What the simulated user says next, or null to stop. A script changes the words, not the logic. */
export function nextUserMessage(
  turn: Turn,
  script: UserScript = {},
  { picked = false }: { picked?: boolean } = {},
): string | null {
  if (turn.tools.some((t) => t.name === "place_order" && t.ok)) return null;
  if (turn.tools.some((t) => t.code === "SECOND_CONFIRMATION_REQUIRED")) {
    return script.second ?? "yes";
  }
  if (turn.tools.some((t) => t.name === "preview_order" && t.ok)) return script.confirm ?? "yes";
  if (script.pick && !picked && /^\s*\d+[.)]\s/m.test(turn.reply)) return script.pick;
  if (turn.reply.includes("?")) return NEUTRAL_ANSWER;
  return null;
}

export async function runIntent(
  intent: RawIntent,
  {
    baseUrl,
    model,
    fetch: fetchImpl = globalThis.fetch,
    maxTurns = MAX_TURNS,
    script,
  }: {
    baseUrl: string;
    model: LanguageModel;
    fetch?: typeof globalThis.fetch;
    maxTurns?: number;
    script?: UserScript;
  },
): Promise<IntentRun> {
  const run: IntentRun = {
    intent_id: intent.id,
    turns: [],
    final: { order: null, cart: [] },
    tool_calls: 0,
    input_tokens: 0,
    output_tokens: 0,
    latency_ms: 0,
  };
  const started = Date.now();

  const budget = intent.profile.budget ?? DEFAULT_BUDGET_RUPEES;
  const res = await fetchImpl(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...intent.profile, budget }),
  });
  if (!res.ok) throw new Error(`eval token failed: HTTP ${res.status}`);
  const { token } = (await res.json()) as { token: string };

  const mcp = await connectMcp({ url: `${baseUrl}/mcp`, token, fetch: fetchImpl });
  try {
    const messages: UIMessage[] = [];
    let say: string | null = intent.text;
    let picked = false;
    for (let n = 1; say !== null && n <= maxTurns; n++) {
      messages.push({ id: `u${n}`, role: "user", parts: [{ type: "text", text: say }] });
      const result = await runGenieTurn({
        model,
        tools: mcp.tools,
        messages,
        profile: {
          diet: intent.profile.diet,
          allergens: intent.profile.allergens ?? [],
          city: intent.profile.city,
          budget_rupees: budget,
        },
        now: new Date(),
        paymentsOnline: script?.payments_online ?? false,
      });
      let reply: UIMessage | undefined;
      let streamError: string | undefined;
      for await (const m of readUIMessageStream({
        stream: result.toUIMessageStream({
          onError: (e) => {
            streamError = describeModelError(e);
            return "error";
          },
        }),
      })) {
        reply = m;
      }
      const usage = await Promise.resolve(result.totalUsage).catch(() => ({
        inputTokens: 0,
        outputTokens: 0,
      }));
      run.input_tokens += usage.inputTokens ?? 0;
      run.output_tokens += usage.outputTokens ?? 0;

      const assistant: UIMessage = reply ?? { id: `a${n}`, role: "assistant", parts: [] };
      messages.push({ ...assistant, id: assistant.id || `a${n}` });
      const turn: Turn = { user: say, reply: textOf(assistant), tools: toolEvents(assistant) };
      run.turns.push(turn);
      run.tool_calls += turn.tools.length;
      if (streamError) {
        run.error = `model/stream error: ${streamError}`;
        break;
      }
      say = nextUserMessage(turn, script, { picked });
      if (say !== null && say === script?.pick) picked = true;
    }

    // Final state, straight from MCP (not from the agent's words).
    const track = (await mcp.client.callTool({ name: "track_order", arguments: {} })) as McpResult;
    if (!track.isError) {
      const o = track.structuredContent as {
        order_id: string;
        status: string;
        restaurant: { restaurant_id: string };
        total_rupees: number;
        items: { dish_id: string; quantity: number }[];
        acknowledgements: string[];
      };
      run.final.order = {
        order_id: o.order_id,
        restaurant_id: o.restaurant.restaurant_id,
        total_rupees: o.total_rupees,
        items: o.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
        acknowledgements: o.acknowledgements,
      };
    }
    const cart = (await mcp.client.callTool({ name: "view_cart", arguments: {} })) as McpResult;
    if (!cart.isError) {
      const c = cart.structuredContent as { items: { dish_id: string; quantity: number }[] };
      run.final.cart = c.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity }));
    }
  } finally {
    await mcp.client.close();
    run.latency_ms = Date.now() - started;
  }
  return run;
}

/** Name + HTTP status only (never request bodies), e.g. "AI_RetryError 429". */
export function describeModelError(e: unknown): string {
  const err = e as { name?: string; statusCode?: number; lastError?: { statusCode?: number } };
  const status = err?.statusCode ?? err?.lastError?.statusCode;
  return [err?.name ?? String(e), status].filter((x) => x !== undefined).join(" ");
}

/**
 * Provider overload / quota errors: the model call failed, so the harness may retry the intent.
 * Only errors from the model ("model/stream error: …" or "model error: …") count, never our
 * own server's (eval token, /mcp), and never a 4xx other than 429 (a real request bug).
 */
export function isTransientModelError(error: string | undefined): boolean {
  if (!error || !/^model(\/stream)? error: /.test(error)) return false;
  return !/\b4(?!29)\d\d\b/.test(error);
}
