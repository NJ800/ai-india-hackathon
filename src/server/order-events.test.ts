import { describe, expect, it } from "vitest";
import { orderEventStream, type TrackedOrder } from "./order-events";

/** Reads the whole stream as text (the stream must end by itself). */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

/** The data of every `order` event, in order. */
function orderEvents(text: string): TrackedOrder[] {
  return text
    .split("\n\n")
    .filter((block) => block.startsWith("event: order\n"))
    .map((block) => JSON.parse(block.split("\ndata: ")[1]!) as TrackedOrder);
}

const order = (status: string, extra: Partial<TrackedOrder> = {}): TrackedOrder => ({
  order_id: "O1",
  status,
  cancelled_at: null,
  ...extra,
});

/** A loader that returns the given statuses one after another, then repeats the last. */
function loaderOf(...statuses: string[]) {
  let i = 0;
  return async () => order(statuses[Math.min(i++, statuses.length - 1)]!);
}

const FAST = { checkMs: 2, heartbeatMs: 1000, maxMs: 2000 };

describe("orderEventStream", () => {
  it("sends the order at once, then only when its status changes, and ends when delivered", async () => {
    const load = loaderOf(
      "PREPARING",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    );
    const text = await readAll(orderEventStream(order("PLACED"), { load, ...FAST }));
    expect(orderEvents(text).map((o) => o.status)).toEqual([
      "PLACED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
  });

  it("tells the browser to reconnect after 3 s", async () => {
    const text = await readAll(orderEventStream(order("DELIVERED"), { load: loaderOf(), ...FAST }));
    expect(text.startsWith("retry: 3000\n\n")).toBe(true);
  });

  it("ends at once for an order that is already final", async () => {
    let loads = 0;
    const load = async () => {
      loads++;
      return order("CANCELLED");
    };
    const text = await readAll(orderEventStream(order("CANCELLED"), { load, ...FAST }));
    expect(orderEvents(text).map((o) => o.status)).toEqual(["CANCELLED"]);
    expect(loads).toBe(0);
  });

  it("sends a cancellation made elsewhere", async () => {
    const load = async () => order("CANCELLED", { cancelled_at: "2026-12-23T10:00:00.000Z" });
    const text = await readAll(orderEventStream(order("PREPARING"), { load, ...FAST }));
    expect(orderEvents(text).at(-1)).toMatchObject({ status: "CANCELLED" });
  });

  it("sends heartbeats while nothing changes, and closes at maxMs", async () => {
    const load = loaderOf("PREPARING");
    const text = await readAll(
      orderEventStream(order("PREPARING"), { load, checkMs: 2, heartbeatMs: 10, maxMs: 60 }),
    );
    expect(orderEvents(text)).toHaveLength(1);
    expect(text).toContain(": ping\n\n");
  });

  it("stops when the client goes away", async () => {
    const controller = new AbortController();
    let loads = 0;
    const load = async () => {
      if (++loads === 3) controller.abort();
      return order("PREPARING");
    };
    await readAll(
      orderEventStream(order("PREPARING"), {
        load,
        signal: controller.signal,
        checkMs: 2,
        heartbeatMs: 1000,
        maxMs: 60_000,
      }),
    );
    expect(loads).toBe(3);
  });

  it("stops reading the order once the reader cancels the stream", async () => {
    let loads = 0;
    const load = async () => {
      loads++;
      return order("PREPARING");
    };
    const stream = orderEventStream(order("PREPARING"), {
      load,
      checkMs: 2,
      heartbeatMs: 1000,
      maxMs: 60_000,
    });
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    const after = loads;
    await new Promise((r) => setTimeout(r, 30));
    expect(loads - after).toBeLessThanOrEqual(1);
  });

  it("closes quietly when a reload fails (the browser reconnects or polls)", async () => {
    const load = async (): Promise<TrackedOrder> => {
      throw new Error("db down");
    };
    const text = await readAll(orderEventStream(order("PREPARING"), { load, ...FAST }));
    expect(orderEvents(text)).toHaveLength(1);
    expect(text).not.toContain("db down");
  });
});
