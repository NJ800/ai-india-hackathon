import type { UIMessage } from "ai";
import { isAffirmative } from "./affirm";
import { parsePaymentChoice } from "./payment-choice";

/**
 * Genie's code-level confirmation gate for place_order (project spec §9).
 *
 * The server already refuses an order without a valid, unexpired preview, so
 * this gate is a second layer that targets the agent itself. The model can
 * only place an order when:
 *  (a) a successful preview_order result was shown to the user in an earlier
 *      turn, and the call uses that preview's confirmation_id;
 *  (b) the user's reply directly to that preview is an explicit affirmative,
 *      and so is every user message since (isAffirmative, or a pure "cash on
 *      delivery" choice such as "cod karna": parsePaymentChoice, not the LLM).
 *      Choosing to pay ONLINE never places an order here: that's web checkout;
 *  (c) no acknowledgements: that direct reply is the latest message.
 *      Acknowledgements (over_budget / high_value): the latest yes directly
 *      answers this gate's own SECOND_CONFIRMATION_REQUIRED refusal for the
 *      same preview, which told the model to state the warning. A yes to some
 *      other question never counts.
 *
 * It reads only the conversation, which holds what the user saw and typed.
 */

export const ACKNOWLEDGEMENTS = ["over_budget", "high_value"] as const;
type Ack = (typeof ACKNOWLEDGEMENTS)[number];

export type GateResult =
  | { ok: true; acknowledgements: Ack[] }
  | {
      ok: false;
      code:
        | "PREVIEW_NOT_SHOWN"
        | "PREVIEW_MISMATCH"
        | "USER_NOT_CONFIRMED"
        | "PAY_ONLINE_AT_CHECKOUT"
        | "SECOND_CONFIRMATION_REQUIRED";
      message: string;
      /** For SECOND_CONFIRMATION_REQUIRED: what the user must accept (the reply is written in code). */
      details?: SecondYesDetails;
    };

export interface SecondYesDetails {
  acknowledgements: Ack[];
  total_rupees: number | null;
}

interface ShownPreview {
  index: number;
  confirmationId: string;
  acks: Ack[];
  totalRupees: number | null;
}

function previewIn(part: UIMessage["parts"][number]): Omit<ShownPreview, "index"> | null {
  const p = part as {
    type: string;
    toolName?: string;
    state?: string;
    output?: { isError?: boolean; structuredContent?: unknown };
  };
  const isPreview =
    (p.type === "dynamic-tool" && p.toolName === "preview_order") ||
    p.type === "tool-preview_order";
  if (!isPreview || p.state !== "output-available" || !p.output || p.output.isError) return null;
  const sc = p.output.structuredContent as
    | { confirmation_id?: unknown; required_acknowledgements?: unknown; total_rupees?: unknown }
    | undefined;
  if (typeof sc?.confirmation_id !== "string") return null;
  const raw = Array.isArray(sc.required_acknowledgements) ? sc.required_acknowledgements : [];
  const acks = ACKNOWLEDGEMENTS.filter((a) => raw.includes(a));
  const totalRupees = typeof sc.total_rupees === "number" ? sc.total_rupees : null;
  return { confirmationId: sc.confirmation_id, acks, totalRupees };
}

/** The most recent successful preview before `end` (exclusive). */
function latestPreview(messages: readonly UIMessage[], end: number): ShownPreview | null {
  for (let i = end - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== "assistant") continue;
    for (let k = m.parts.length - 1; k >= 0; k--) {
      const found = previewIn(m.parts[k]!);
      if (found) return { index: i, ...found };
    }
  }
  return null;
}

/** A reply that confirms: a strict yes, or a pure cash-on-delivery choice ("cod karna"). */
export function confirmsOrder(text: string): boolean {
  return isAffirmative(text) || parsePaymentChoice(text) === "COD";
}

function textOf(m: UIMessage): string {
  return m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");
}

const ACK_WARNING: Record<Ack, string> = {
  over_budget: "the total is over the user's budget",
  high_value: "the total is over ₹2,000",
};

export function checkPlaceOrder(
  messages: readonly UIMessage[],
  args: { confirmation_id?: unknown },
): GateResult {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") {
      lastUser = i;
      break;
    }
  }

  const shown = latestPreview(messages, lastUser === -1 ? 0 : lastUser);
  if (!shown) {
    return {
      ok: false,
      code: "PREVIEW_NOT_SHOWN",
      message:
        "Not placed. Call preview_order, show the user the items, total and ETA, and ask them to confirm. Place the order only after they reply yes.",
    };
  }

  if (args.confirmation_id !== shown.confirmationId) {
    return {
      ok: false,
      code: "PREVIEW_MISMATCH",
      message:
        "Not placed. This preview was not shown to the user before their reply. Do not call preview_order or place_order again in this turn: show the order summary and ask them to confirm.",
    };
  }

  // "online" / "upi": they want to pay online, which happens at web checkout, never in chat.
  if (lastUser !== -1 && parsePaymentChoice(textOf(messages[lastUser]!)) === "ONLINE") {
    return {
      ok: false,
      code: "PAY_ONLINE_AT_CHECKOUT",
      message:
        "Not placed. The user wants to pay online. Do not call preview_order or place_order again: tell them in one line to open checkout (/cart) to pay online, or say COD to pay on delivery.",
    };
  }

  const notConfirmed: GateResult = {
    ok: false,
    code: "USER_NOT_CONFIRMED",
    message:
      "Not placed. The user has not clearly confirmed this preview. Do not call place_order again in this turn. If they asked for a change, make it first. Then call preview_order once, show that summary, and ask one short question: should you place it (yes / haan, or cash on delivery)? Their next yes must answer that summary.",
  };

  // The first yes must answer the preview itself (not some later question),
  // and nothing the user said since the preview may be anything but a yes.
  const firstReply = messages[shown.index + 1];
  const replies = messages.slice(shown.index + 1).filter((m) => m.role === "user");
  if (firstReply?.role !== "user" || !replies.every((m) => confirmsOrder(textOf(m)))) {
    return notConfirmed;
  }

  if (shown.acks.length === 0) {
    // One yes, given directly to the preview.
    return lastUser === shown.index + 1 ? { ok: true, acknowledgements: [] } : notConfirmed;
  }

  const details = { acknowledgements: shown.acks, total_rupees: shown.totalRupees };
  // Acknowledgements: the latest yes must answer the gate's own warning for
  // this preview, which told the model to state the budget / ₹2,000 issue.
  const answersWarning =
    lastUser > shown.index + 1 && hasSecondConfirmationRefusal(messages[lastUser - 1], shown);
  // The OK on the warning itself must be a plain yes: a payment choice ("cash",
  // "COD") says how to pay, not that the user accepts the budget / ₹2,000 total.
  if (answersWarning && !isAffirmative(textOf(messages[lastUser]!))) {
    return {
      ok: false,
      code: "SECOND_CONFIRMATION_REQUIRED",
      message: `Not placed. A payment choice is not an OK on the total. Tell the user again that ${shown.acks.map((a) => ACK_WARNING[a]).join(" and ")} and ask for a clear yes (haan / yes). Do not call preview_order again.`,
      details,
    };
  }
  if (!answersWarning) {
    const why = shown.acks.map((a) => ACK_WARNING[a]).join(" and ");
    return {
      ok: false,
      code: "SECOND_CONFIRMATION_REQUIRED",
      message: `Not placed yet. Tell the user clearly that ${why} (state the total), and ask them to confirm once more. Do not call preview_order again. Place the order only after a second explicit yes.`,
      details,
    };
  }

  return { ok: true, acknowledgements: shown.acks };
}

/** Does this assistant message hold the gate's SECOND_CONFIRMATION_REQUIRED refusal for `shown`? */
function hasSecondConfirmationRefusal(m: UIMessage | undefined, shown: ShownPreview): boolean {
  if (m?.role !== "assistant") return false;
  return m.parts.some((part) => {
    const p = part as {
      type: string;
      toolName?: string;
      state?: string;
      input?: { confirmation_id?: unknown };
      output?: { isError?: boolean; content?: { type: string; text?: string }[] };
    };
    const isPlace =
      (p.type === "dynamic-tool" && p.toolName === "place_order") || p.type === "tool-place_order";
    if (!isPlace || p.state !== "output-available" || !p.output?.isError) return false;
    if (p.input?.confirmation_id !== shown.confirmationId) return false;
    const text = p.output.content?.find((c) => c.type === "text")?.text ?? "";
    try {
      return (JSON.parse(text) as { code?: unknown }).code === "SECOND_CONFIRMATION_REQUIRED";
    } catch {
      return false;
    }
  });
}
