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
import {
  conversationState,
  pickNote,
  recentOpeners,
  referenceNote,
  resolvePick,
  resolveReference,
  stateNote,
} from "./context";
import {
  openerNote,
  toneNote,
  toneOf,
  untrackedRestrictionNote,
  withAmbiguityHold,
  withSearchCleanup,
} from "./conversation";
import { conversationLimits, limitsNote, withConversationLimits } from "./limits";
import { understand, understandingNote } from "./understand";
import { checkPlaceOrder, confirmsOrder } from "./gate";
import { replyLanguage, type ReplyLanguage } from "./language";
import { systemPrompt, type PromptProfile } from "./prompt";
import { withRequestAllergens } from "./request-allergens";
import { placedInConversation, replyGuard, withTurnGuards } from "./turn-guard";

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
function gateError(code: string, message: string, details: object = {}) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ code, message, details }) }],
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
        if (!gate.ok) return gateError(gate.code, gate.message, gate.details);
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
  /** Web checkout offers online payment (test keys configured). */
  paymentsOnline?: boolean;
  abortSignal?: AbortSignal;
  onEnd?: () => void | Promise<void>;
}

/** One Genie turn. Shared by the chat route (streamed to the UI) and the eval runner (headless). */
const textOf = (m: UIMessage) =>
  m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");

/**
 * Facts resolved in code for this turn, given to the model as short notes:
 * what the message means (language pack), what "ye" / "do kar do" refer to,
 * the conversation state, and the user's own limits. Notes inform; the tools,
 * the gate and the server still enforce.
 */
export function turnNotes(
  turn: Pick<GenieTurn, "messages" | "profile">,
  language: ReplyLanguage = "english",
): string[] {
  const msgs = turn.messages;
  const last = msgs.at(-1);
  const prevAssistant = [...msgs.slice(0, -1)].reverse().find((m) => m.role === "assistant");
  const notes: (string | null)[] = [];
  if (last?.role === "user") {
    notes.push(
      understandingNote(
        understand(textOf(last), {
          previousAssistant: prevAssistant ? textOf(prevAssistant) : undefined,
          profileDiet: turn.profile.diet,
        }),
      ),
    );
  }
  const ref = resolveReference(msgs);
  const pick = ref ? null : resolvePick(msgs);
  notes.push(ref ? referenceNote(ref) : pick ? pickNote(pick) : null);
  notes.push(limitsNote(conversationLimits(msgs)));
  if (last?.role === "user") {
    notes.push(toneNote(toneOf(textOf(last)), recentOpeners(msgs, 1)[0] ?? null));
    notes.push(untrackedRestrictionNote(textOf(last)));
  }
  notes.push(openerNote(recentOpeners(msgs), language));
  if (msgs.some((m) => m.role === "assistant")) notes.push(stateNote(conversationState(msgs)));
  return notes.filter((n): n is string => !!n);
}

export async function runGenieTurn(turn: GenieTurn) {
  // One-off allergens said in the chat are enforced in code, then the place_order gate.
  // Loop guards wrap everything, so they see the gate's refusals.
  const userTexts = turn.messages.filter((m) => m.role === "user").map(textOf);
  const language = replyLanguage(userTexts);
  // The user's own limits ("200 ke andar") are kept in code for the whole chat.
  const guard = withTurnGuards(
    withConfirmationGate(
      withConversationLimits(
        withAmbiguityHold(
          withRequestAllergens(withSearchCleanup(turn.tools), turn.messages),
          turn.messages,
        ),
        turn.messages,
        language,
      ),
      turn.messages,
    ),
  );
  const tools = guard.tools;
  const notes = turnNotes(turn, language);
  return streamText({
    model: turn.model,
    instructions: systemPrompt({
      profile: turn.profile,
      now: turn.now,
      usual: turn.usual,
      language,
      notes,
      paymentsOnline: turn.paymentsOnline ?? false,
    }),
    messages: await convertToModelMessages(turn.messages.slice(-MODEL_HISTORY), {
      tools,
      ignoreIncompleteToolCalls: true,
    }),
    tools,
    // A refusal that needs a second yes ends the turn: replyGuard writes the warning in code.
    stopWhen: [isStepCount(GENIE_MAX_STEPS), () => guard.needsSecondYes],
    // The last step has no tools, so a turn that used up its steps still ends with a reply
    // instead of silence (seen in evals: 10 searches, then nothing). stepNumber counts from 0.
    // A loop guard that fired also turns tools off: the model must now answer.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= GENIE_MAX_STEPS - 1 || guard.stopTools
        ? { toolChoice: "none" as const }
        : undefined,
    // Never end a turn without text, and never say "placed" when nothing was placed.
    experimental_transform: replyGuard(language, {
      confirming: confirmsOrder(userTexts.at(-1) ?? ""),
      placedBefore: placedInConversation(turn.messages),
    }),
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
