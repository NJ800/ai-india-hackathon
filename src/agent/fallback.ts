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

/**
 * One model that tries `links` in order (Genie: Gemini key 1, Gemini key 2,
 * Groq). The switch happens only when a call fails before producing anything:
 * provider rate limits and outages are reported when the call starts, so a
 * stream that has begun is never replayed elsewhere and a reply is never doubled.
 *
 * A link that answered 429 is skipped for COOLDOWN_MS (per server instance), so
 * later steps of the same turn don't wait on a key that is already limited. If
 * every link is cooling down, all are tried anyway rather than failing outright.
 *
 * Logs only link numbers and HTTP status: never keys, prompts or replies.
 */
export function withFallback(
  links: readonly LanguageModelV4[],
  { now = Date.now }: { now?: () => number } = {},
): LanguageModelV4 {
  if (links.length === 0) throw new Error("withFallback needs at least one model");
  const coolUntil = new Array<number>(links.length).fill(0);

  async function attempt<T>(call: (m: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    const t = now();
    let order = links.map((_, i) => i).filter((i) => coolUntil[i]! <= t);
    if (order.length === 0) order = links.map((_, i) => i);
    let lastError: unknown;
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      try {
        return await call(links[i]!);
      } catch (err) {
        if (!shouldFallBack(err)) throw err;
        lastError = err;
        const status = (err as APICallError).statusCode;
        if (status === 429) coolUntil[i] = now() + COOLDOWN_MS;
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

  const primary = links[0]!;
  return {
    specificationVersion: "v4",
    provider: "genie-fallback",
    modelId: primary.modelId,
    // Only URLs every link can fetch itself (Genie sends text only, so this is moot today).
    supportedUrls: {},
    doGenerate: (options: LanguageModelV4CallOptions) => attempt((m) => m.doGenerate(options)),
    doStream: (options: LanguageModelV4CallOptions) => attempt((m) => m.doStream(options)),
  };
}
