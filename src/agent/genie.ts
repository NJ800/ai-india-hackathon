import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import {
  convertToModelMessages,
  isStepCount,
  streamText,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai";
import type { UsualOrder } from "@/server/services/usual";
import { checkPlaceOrder } from "./gate";
import { systemPrompt, type PromptProfile } from "./prompt";
import { withRequestAllergens } from "./request-allergens";

/** Upper bound on model steps (tool calls + replies) per user message. */
export const GENIE_MAX_STEPS = 10;
/**
 * Only the most recent messages are sent to the model (cost and quota bound).
 * The confirmation gate still reads the whole conversation.
 */
export const MODEL_HISTORY = 24;

/**
 * Connect to Twiggy's own /mcp as the user (bearer token), exactly like an
 * external client would. Genie gets no private shortcut into the services.
 */
export async function connectMcp({
  url,
  token,
  fetch,
}: {
  url: string;
  token: string;
  fetch?: typeof globalThis.fetch;
}): Promise<{ client: MCPClient; tools: ToolSet }> {
  const client = await createMCPClient({
    clientName: "genie",
    transport: {
      type: "http",
      url,
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      ...(fetch ? { fetch } : {}),
    },
  });
  try {
    return { client, tools: await client.tools() };
  } catch (e) {
    await client.close();
    throw e;
  }
}

/** MCP-shaped error result, so the model and the UI trace see it like any other tool error. */
function gateError(code: string, message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ code, message, details: {} }) }],
  };
}

/**
 * Wrap place_order with the code-level confirmation gate (see gate.ts). The
 * gate reads the conversation as the user saw it (`messages`), not anything the
 * model produced in this turn. When it passes, the acknowledgements the user
 * agreed to are taken from the preview itself, not from the model.
 */
export function withConfirmationGate(tools: ToolSet, messages: readonly UIMessage[]): ToolSet {
  const place = tools.place_order;
  if (!place?.execute) throw new Error("MCP server did not expose place_order");
  const execute = place.execute.bind(place);
  return {
    ...tools,
    place_order: {
      ...place,
      execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
        const args = (input ?? {}) as { confirmation_id?: unknown };
        const gate = checkPlaceOrder(messages, args);
        if (!gate.ok) return gateError(gate.code, gate.message);
        return execute({ ...args, acknowledgements: gate.acknowledgements }, options);
      },
    } as typeof place,
  };
}

export interface GenieTurn {
  model: LanguageModel;
  /** MCP tools for the user (from connectMcp). */
  tools: ToolSet;
  /** The whole conversation so far, ending with the user's latest message. */
  messages: UIMessage[];
  profile: PromptProfile;
  now: Date;
  usual?: UsualOrder | null;
  abortSignal?: AbortSignal;
  onEnd?: () => void | Promise<void>;
}

/** One Genie turn. Shared by the chat route (streamed to the UI) and the eval runner (headless). */
export async function runGenieTurn(turn: GenieTurn) {
  // One-off allergens said in the chat are enforced in code, then the place_order gate.
  const tools = withConfirmationGate(
    withRequestAllergens(turn.tools, turn.messages),
    turn.messages,
  );
  return streamText({
    model: turn.model,
    instructions: systemPrompt({ profile: turn.profile, now: turn.now, usual: turn.usual }),
    messages: await convertToModelMessages(turn.messages.slice(-MODEL_HISTORY), {
      tools,
      ignoreIncompleteToolCalls: true,
    }),
    tools,
    stopWhen: isStepCount(GENIE_MAX_STEPS),
    // The last step has no tools, so a turn that used up its steps still ends with a reply
    // instead of silence (seen in evals: 10 searches, then nothing). stepNumber counts from 0.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= GENIE_MAX_STEPS - 1 ? { toolChoice: "none" as const } : undefined,
    temperature: 0,
    abortSignal: turn.abortSignal,
    // Replaces the SDK's default logging, which prints the whole failed request
    // (the user's messages and the profile in the system prompt). Name and status only.
    onError: ({ error }) => {
      const e = error as { name?: string; statusCode?: number; lastError?: unknown };
      const last = e?.lastError as { name?: string; statusCode?: number } | undefined;
      console.error(
        "[genie] model error:",
        e?.name ?? typeof error,
        e?.statusCode ?? "",
        last ? `(last attempt: ${last.name ?? "?"} ${last.statusCode ?? ""})` : "",
      );
    },
    ...(turn.onEnd ? { onEnd: turn.onEnd } : {}),
  });
}
