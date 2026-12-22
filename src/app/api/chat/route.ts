import { validateUIMessages, type UIMessage } from "ai";
import { chatErrorMessage } from "@/agent/errors";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { connectMcp, runGenieTurn } from "@/agent/genie";
import { stepTimingMetadata } from "@/agent/timing";
import { genieModel } from "@/agent/model";
import { paymentGateway } from "@/server/payments/razorpay";
import { env } from "@/env";
import { getDb } from "@/server/db/client";
import { AppError, parseOrThrow } from "@/server/errors";
import { handle, limiter, readJson, requireUser } from "@/server/http";
import { deleteMcpToken, issueMcpToken } from "@/server/services/tokens";
import { usualOrder } from "@/server/services/usual";

export const maxDuration = 60;

/** Genie turns per user per minute (each turn is up to 8 LLM steps). */
const checkRate = limiter({ limit: 20, windowMs: 60_000 });
/** All users together, per instance: protects the shared LLM key's quota. */
const checkGlobalRate = limiter({ limit: 120, windowMs: 60_000 });
/** Conversation history incl. tool results. Only the recent part goes to the model. */
const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 80;
/** Genie's MCP token lives for one turn; the TTL only matters if deletion fails. */
const TURN_TOKEN_TTL_MS = 10 * 60 * 1000;

const bodySchema = z.object({ messages: z.array(z.unknown()).min(1).max(MAX_MESSAGES) });

/** Parts a browser conversation may contain. Users send text only; no system messages or files. */
const ALLOWED_PARTS: Record<string, ReadonlySet<string>> = {
  user: new Set(["text"]),
  assistant: new Set(["text", "dynamic-tool", "step-start", "reasoning"]),
};

function checkShape(messages: UIMessage[]) {
  for (const m of messages) {
    const allowed = ALLOWED_PARTS[m.role];
    if (!allowed || !m.parts.every((p) => allowed.has(p.type))) {
      throw new AppError("VALIDATION_ERROR", "Unsupported message role or part type", 400);
    }
  }
}

/**
 * Where Genie's MCP client connects. Never derived from the Host header in
 * production: a forged Host would otherwise send the user's token elsewhere.
 */
function mcpUrl(req: NextRequest): string {
  const e = env();
  if (e.APP_URL) return new URL("/mcp", e.APP_URL).toString();
  if (e.VERCEL_URL) return `https://${e.VERCEL_URL}/mcp`;
  if (e.NODE_ENV !== "production") return new URL("/mcp", req.nextUrl.origin).toString();
  throw new AppError("MCP_UNAVAILABLE", "Genie is not configured: set APP_URL on the server.", 503);
}

/**
 * One Genie turn: the logged-in user's conversation in, a UI message stream out.
 * The agent reaches the commerce services only through our own /mcp, with a
 * short-lived token for this user, so it has exactly the powers (and guardrails)
 * of any external MCP client, plus the confirmation gate in src/agent/gate.ts.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    checkRate(`chat:${me.id}`);
    checkGlobalRate("chat:all");
    const model = await genieModel(env());

    const body = parseOrThrow(
      bodySchema,
      await readJson(req, { requireJsonType: true, maxBytes: MAX_BODY_BYTES }),
    );
    let messages: UIMessage[];
    try {
      messages = await validateUIMessages({ messages: body.messages });
    } catch {
      throw new AppError("VALIDATION_ERROR", "Invalid chat messages", 400);
    }
    checkShape(messages);
    if (messages.at(-1)?.role !== "user") {
      throw new AppError("VALIDATION_ERROR", "The last message must be from the user", 400);
    }

    // Offer "your usual" only at the start of a conversation.
    const firstTurn = messages.filter((m) => m.role === "user").length === 1;
    const usual = firstTurn ? await usualOrder(db, me.id) : null;

    const url = mcpUrl(req);
    const { token } = await issueMcpToken(db, me.id, { ttlMs: TURN_TOKEN_TTL_MS });
    let cleaned = false;
    let mcp: Awaited<ReturnType<typeof connectMcp>> | undefined;
    const cleanup = async () => {
      if (cleaned) return;
      cleaned = true;
      await mcp?.client.close().catch(() => {});
      await deleteMcpToken(db, token).catch(() => {});
    };

    try {
      mcp = await connectMcp({ url, token });
    } catch (e) {
      await cleanup();
      console.error("[chat] MCP connect failed:", e instanceof Error ? e.name : typeof e);
      throw new AppError("MCP_UNAVAILABLE", "Genie couldn't reach the ordering tools", 502);
    }

    try {
      const result = await runGenieTurn({
        model,
        tools: mcp.tools,
        messages,
        profile: {
          diet: me.diet,
          allergens: me.allergens,
          city: me.city,
          budget_rupees: me.budgetPaise / 100,
        },
        now: new Date(),
        usual,
        paymentsOnline: paymentGateway() !== null,
        abortSignal: req.signal,
        onEnd: cleanup,
      });
      return result.toUIMessageStreamResponse({
        originalMessages: messages,
        headers: { "Cache-Control": "no-store" },
        // Step timestamps for "How I did this" (timing only, no content).
        messageMetadata: ({ part }) => stepTimingMetadata(part),
        // Also called for each failed tool call (the loop continues), so it must
        // not close the MCP client: cleanup happens in the onEnd hooks only.
        onError: (err) => {
          console.error("[chat] stream error:", err instanceof Error ? err.name : typeof err);
          return chatErrorMessage(err);
        },
        onEnd: cleanup,
      });
    } catch (e) {
      await cleanup();
      throw e;
    }
  });
}
