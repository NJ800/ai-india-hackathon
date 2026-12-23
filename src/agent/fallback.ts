import { APICallError } from "@ai-sdk/provider";
import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";

/** How long a rate-limited (429) link is skipped before it is tried again. */
export const COOLDOWN_MS = 60_000;

/**
 * Move to the next model only when this one couldn't serve the call at all:
 * a rate limit (429), a server error (5xx), or no connection. Request and key
 * errors (400/401/403…), aborts and anything unknown are real errors and are
 * thrown unchanged, so a bad request is never retried on another provider.
 */
export function shouldFallBack(err: unknown): boolean {
  // Providers pass a failed connection through as fetch's own TypeError ("fetch failed").
  if (err instanceof TypeError && /fetch failed|network/i.test(err.message)) return true;
  if (!APICallError.isInstance(err)) return false;
  const s = err.statusCode;
  if (s === undefined) return err.isRetryable; // could not reach the provider
  return s === 429 || s >= 500;
}

/** One model call, as reported to `onServe`: which link answered and its tokens. */
export interface ServedCall {
  /** 1-based position in the chain (1 = the main model). */
  link: number;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
}

export interface FallbackOptions {
  now?: () => number;
  /** Called once per successful call (evals use it to price each provider). */
  onServe?: (call: ServedCall) => void;
  /**
   * Where cooldowns are kept: link key → time it may be tried again. Pass one store
   * for the whole server so a rate-limited key stays skipped across requests (the
   * chat route builds a new chain for each). Default: a store for this chain only.
   */
  cooldowns?: Map<string, number>;
}

interface UsageLike {
  inputTokens?: { total?: number };
  outputTokens?: { total?: number };
}

const tokensOf = (usage: UsageLike | undefined) => ({
  inputTokens: usage?.inputTokens?.total ?? 0,
  outputTokens: usage?.outputTokens?.total ?? 0,
});

/**
 * One model that tries `links` in order (Genie: Gemini key 1, Gemini key 2,
 * Groq). The switch happens only when a call fails before producing anything:
 * provider rate limits and outages are reported when the call starts, so a
 * stream that has begun is never replayed elsewhere and a reply is never doubled.
 *
 * A link that answered 429 is skipped for COOLDOWN_MS, in `cooldowns` (shared by the
 * whole server instance in production), so later calls don't wait on a key that is
 * already limited. If every link is cooling down, all are tried anyway.
 *
 * Logs only link numbers and HTTP status: never keys, prompts or replies.
 */
export function withFallback(
  links: readonly LanguageModelV4[],
  { now = Date.now, onServe, cooldowns = new Map() }: FallbackOptions = {},
): LanguageModelV4 {
  if (links.length === 0) throw new Error("withFallback needs at least one model");
  // Position, provider and model identify a link (key 1 and key 2 differ by position).
  const keys = links.map((m, i) => `${i}:${m.provider}:${m.modelId}`);
  const coolingUntil = (i: number) => cooldowns.get(keys[i]!) ?? 0;

  /** Runs `call` on the first link that can serve it; returns the result and the link used. */
  async function attempt<T>(
    call: (m: LanguageModelV4) => PromiseLike<T>,
  ): Promise<{ result: T; index: number }> {
    const t = now();
    let order = links.map((_, i) => i).filter((i) => coolingUntil(i) <= t);
    if (order.length === 0) order = links.map((_, i) => i);
    let lastError: unknown;
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      try {
        return { result: await call(links[i]!), index: i };
      } catch (err) {
        if (!shouldFallBack(err)) throw err;
        lastError = err;
        const status = (err as APICallError).statusCode;
        if (status === 429) cooldowns.set(keys[i]!, now() + COOLDOWN_MS);
        const next = order[k + 1];
        if (next !== undefined) {
          console.warn(
            `[genie] model fallback: link ${i + 1} → ${next + 1} (${status ?? "no connection"})`,
          );
        }
      }
    }
    throw lastError;
  }

  const report = (index: number, usage: UsageLike | undefined) =>
    onServe?.({ link: index + 1, modelId: links[index]!.modelId, ...tokensOf(usage) });

  const primary = links[0]!;
  return {
    specificationVersion: "v4",
    provider: "genie-fallback",
    modelId: primary.modelId,
    // Only URLs every link can fetch itself (Genie sends text only, so this is moot today).
    supportedUrls: {},

    async doGenerate(options: LanguageModelV4CallOptions) {
      const { result, index } = await attempt((m) => m.doGenerate(options));
      report(index, result.usage as UsageLike);
      return result;
    },

    async doStream(options: LanguageModelV4CallOptions) {
      const { result, index } = await attempt((m) => m.doStream(options));
      if (!onServe) return result;
      // Pass every part through unchanged; read the token usage from the finish part.
      const stream = result.stream.pipeThrough(
        new TransformStream({
          transform(part, controller) {
            if (part.type === "finish") report(index, part.usage as UsageLike);
            controller.enqueue(part);
          },
        }),
      );
      return { ...result, stream };
    },
  };
}
