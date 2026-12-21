/**
 * In-memory fixed-window rate limiter. On serverless each instance has its own
 * counters, so this is a per-instance brake against abuse, not a global quota
 * (documented in DECISIONS.md). Good enough to stop a single client hammering
 * /api/eval/token or login without adding a Redis dependency.
 */
export function createRateLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}) {
  const windows = new Map<string, { start: number; count: number }>();

  function evictExpired(now: number) {
    for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
    // Still full (a flood of distinct keys in one window): drop the oldest entries.
    while (windows.size >= maxKeys) {
      const first = windows.keys().next().value;
      if (first === undefined) break;
      windows.delete(first);
    }
  }

  return {
    hit(key: string, now: number = Date.now()): { ok: true } | { ok: false; retryAfterS: number } {
      let w = windows.get(key);
      if (!w || now - w.start >= windowMs) {
        if (!w && windows.size >= maxKeys) evictExpired(now);
        w = { start: now, count: 0 };
        windows.set(key, w);
      }
      if (w.count >= limit) {
        return { ok: false, retryAfterS: Math.ceil((w.start + windowMs - now) / 1000) };
      }
      w.count++;
      return { ok: true };
    },
    size: () => windows.size,
  };
}
