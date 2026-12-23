/**
 * Live order tracking over Server-Sent Events (G3).
 *
 * An order's status is worked out from its stored schedule each time it is read,
 * so there is nothing to push from: the stream re-reads the order every few
 * seconds and sends it only when the status changes. It ends when the order is
 * delivered or cancelled, when the client goes away, or after `maxMs` (below the
 * function's time limit); the browser's EventSource then reconnects by itself.
 */

/** The fields this stream compares; the rest of the order is passed through as is. */
export interface TrackedOrder {
  order_id: string;
  status: string;
  cancelled_at: string | null;
  [field: string]: unknown;
}

export interface OrderEventOptions {
  /** Reads the order again (scoped to the user by the caller). */
  load: () => Promise<TrackedOrder>;
  /** Aborted when the client disconnects. */
  signal?: AbortSignal;
  /** How often to re-read the order. */
  checkMs?: number;
  /** How often to send a comment line, so proxies keep the connection open. */
  heartbeatMs?: number;
  /** When to close the stream; the browser reconnects. */
  maxMs?: number;
}

const FINAL_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

/** Browser wait before reconnecting after the stream ends. */
const RECONNECT_MS = 3000;

export const ORDER_EVENT_DEFAULTS = {
  checkMs: 2000,
  heartbeatMs: 15_000,
  maxMs: 50_000,
} as const;

export function orderEventStream(
  first: TrackedOrder,
  {
    load,
    signal,
    checkMs = ORDER_EVENT_DEFAULTS.checkMs,
    heartbeatMs = ORDER_EVENT_DEFAULTS.heartbeatMs,
    maxMs = ORDER_EVENT_DEFAULTS.maxMs,
  }: OrderEventOptions,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  // Stops the loop when the client disconnects or the reader cancels the stream.
  const stop = new AbortController();
  signal?.addEventListener("abort", () => stop.abort(), { once: true });

  return new ReadableStream<Uint8Array>({
    cancel() {
      stop.abort();
    },
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const sendOrder = (order: TrackedOrder) =>
        send(`event: order\ndata: ${JSON.stringify(order)}\n\n`);

      send(`retry: ${RECONNECT_MS}\n\n`);
      sendOrder(first);

      const startedAt = Date.now();
      let lastHeartbeat = startedAt;
      let lastKey = changeKey(first);
      let current = first;

      while (!FINAL_STATUSES.has(current.status) && !stop.signal.aborted) {
        if (Date.now() - startedAt >= maxMs) break;
        await sleep(checkMs, stop.signal);
        if (stop.signal.aborted) break;

        try {
          current = await load();
        } catch {
          break; // never leak the error; the browser reconnects or falls back to polling
        }
        if (stop.signal.aborted) break;
        const key = changeKey(current);
        if (key !== lastKey) {
          sendOrder(current);
          lastKey = key;
        }

        if (Date.now() - lastHeartbeat >= heartbeatMs) {
          send(": ping\n\n");
          lastHeartbeat = Date.now();
        }
      }
      try {
        controller.close();
      } catch {
        // The reader cancelled the stream, which already closed it.
      }
    },
  });
}

/** What counts as a change worth sending. */
function changeKey(order: TrackedOrder): string {
  return `${order.status}|${order.cancelled_at ?? ""}`;
}

/** Waits `ms`, or less if the signal aborts first. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}
