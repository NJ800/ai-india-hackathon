import type { TextStreamPart, ToolSet } from "ai";
import { describe, expect, it } from "vitest";
import { claimsPlaced, FALLBACK, replyGuard, secondYesWarning, withTurnGuards } from "./turn-guard";

type Part = TextStreamPart<ToolSet>;

async function run(parts: Part[], opts?: Parameters<typeof replyGuard>[1]): Promise<string> {
  const ts = replyGuard("english", opts)({ tools: {}, stopStream: () => {} } as never);
  const writer = ts.writable.getWriter();
  const out: Part[] = [];
  const reading = (async () => {
    const r = ts.readable.getReader();
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      out.push(value);
    }
  })();
  for (const p of parts) await writer.write(p);
  await writer.close();
  await reading;
  return out
    .filter((p): p is Extract<Part, { type: "text-delta" }> => p.type === "text-delta")
    .map((p) => p.text)
    .join("");
}

const result = (toolName: string, output: unknown) =>
  ({ type: "tool-result", toolName, toolCallId: "c", input: {}, output }) as unknown as Part;
const finish = { type: "finish" } as unknown as Part;

describe("replyGuard", () => {
  it("adds a line only when the turn has no text", async () => {
    expect(await run([finish])).toBe(FALLBACK.english.none);
    expect(
      await run([{ type: "text-delta", id: "t", text: "Hi" } as unknown as Part, finish]),
    ).toBe("Hi");
  });

  it("never claims a placed order for a failed place_order, coded or not", async () => {
    const uncoded = { isError: true, content: [{ type: "text", text: "boom" }] };
    expect(await run([result("place_order", uncoded), finish])).toBe(FALLBACK.english.none);
    const ok = { structuredContent: { order_id: "o" }, content: [] };
    expect(await run([result("place_order", ok), finish])).toBe(FALLBACK.english.placed);
  });
});

describe("a reply never says 'placed' when nothing was placed (live bug, 25 Dec)", () => {
  const text = (t: string) =>
    [
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", text: t.slice(0, 12) },
      { type: "text-delta", id: "t", text: t.slice(12) },
      { type: "text-end", id: "t" },
    ] as unknown as Part[];
  const refusal = (code: string, details = {}) =>
    result("place_order", {
      isError: true,
      content: [{ type: "text", text: JSON.stringify({ code, details }) }],
    });
  const placed = result("place_order", { structuredContent: { order_id: "o" }, content: [] });
  // Word for word what production said after the gate refused.
  const LIE =
    "Done! Your order is placed: Masala Cafe 68, 10× Hyderabadi Chicken Biryani. Total ₹2,445.50, about 42 min, cash on delivery. Order ID: 54002fa3eed38a25c1ba133a56513239.";

  it("replaces the claim after a refusal", async () => {
    const out = await run([refusal("USER_NOT_CONFIRMED"), ...text(LIE), finish]);
    expect(out).toBe(FALLBACK.english.none);
  });

  it("replaces the claim when the model never called place_order", async () => {
    expect(await run([...text(LIE), finish], { confirming: true })).toBe(FALLBACK.english.none);
  });

  it("a second yes is always asked for in code, whatever the model says", async () => {
    const r = refusal("SECOND_CONFIRMATION_REQUIRED", {
      acknowledgements: ["over_budget", "high_value"],
      total_rupees: 2445.5,
    });
    const want =
      "Not placed yet. The total of ₹2,445.50 is over your budget and over ₹2,000. Reply yes once more to place it anyway.";
    expect(await run([r, ...text(LIE), finish])).toBe(want);
    expect(await run([r, finish], { confirming: true })).toBe(want);
    // An earlier real order in the chat doesn't make this one real.
    expect(await run([r, ...text(LIE), finish], { placedBefore: true })).toBe(want);
  });

  it("keeps true claims and ordinary replies", async () => {
    expect(await run([placed, ...text(LIE), finish], { confirming: true })).toBe(LIE);
    expect(await run([...text(LIE), finish], { confirming: true, placedBefore: true })).toBe(LIE);
    const ask = "Your cart changed, so I haven't placed it. Shall I show a new summary?";
    expect(await run([refusal("CART_CHANGED"), ...text(ask), finish])).toBe(ask);
  });

  it.each([
    ["Your order has been placed!", true],
    ["I've placed your order.", true],
    ["Ho gaya! Order place ho gaya: Order ID `5fc1b3c3-b229-4c13-8761-61a216ba6670`", true],
    ["ऑर्डर हो गया", true],
    ["Shall I place it?", false],
    ["You'll be asked to confirm twice before the order is placed.", false],
    ["Your order isn't placed yet.", false],
    ["Kuch order nahi hua.", false],
    ["Once your order is placed, I can track it.", false],
  ])("claimsPlaced(%j) = %s", (t, want) => {
    expect(claimsPlaced(t)).toBe(want);
  });

  it("the warning itself is never read as a claim, in any language", () => {
    const d = { acknowledgements: ["over_budget" as const], total_rupees: 740.3 };
    for (const l of ["english", "hinglish", "hindi"] as const) {
      expect(claimsPlaced(secondYesWarning(l, d))).toBe(false);
      expect(secondYesWarning(l, d)).toContain("₹740.30");
      expect(claimsPlaced(FALLBACK[l].none)).toBe(false);
    }
  });
});

describe("withTurnGuards", () => {
  it("a failed cart tool without a code doesn't re-open previews after a refusal", async () => {
    const refusal = {
      isError: true,
      content: [{ type: "text", text: JSON.stringify({ code: "USER_NOT_CONFIRMED" }) }],
    };
    const g = withTurnGuards({
      place_order: { execute: async () => refusal },
      update_cart_item: {
        execute: async () => ({ isError: true, content: [{ type: "text", text: "x" }] }),
      },
      preview_order: { execute: async () => ({ content: [] }) },
    } as unknown as ToolSet);
    const call = (name: string, input: object) =>
      g.tools[name]!.execute!(
        input as never,
        { toolCallId: "c", messages: [] } as never,
      ) as Promise<{
        content: { text: string }[];
      }>;
    await call("place_order", { confirmation_id: "a" });
    // The one fresh summary allowed after USER_NOT_CONFIRMED (see the next test)…
    expect((await call("preview_order", {})).content).toEqual([]);
    // …then a failed cart tool doesn't re-open previews.
    await call("update_cart_item", { dish_id: "D1", quantity: 2 });
    const r = await call("preview_order", { again: 1 });
    expect(JSON.parse(r.content[0]!.text).code).toBe("ALREADY_PREVIEWED");
    expect(g.stopTools).toBe(true);
  });

  it.each([
    ["USER_NOT_CONFIRMED", true],
    ["PREVIEW_MISMATCH", false],
    ["SECOND_CONFIRMATION_REQUIRED", false],
    ["PREVIEW_NOT_SHOWN", false],
  ])(
    "after %s: one fresh summary allowed = %s, never two (live dead end: a later 'cod karna' could never place)",
    async (code, allowed) => {
      const g = withTurnGuards({
        place_order: {
          execute: async () => ({
            isError: true,
            content: [{ type: "text", text: JSON.stringify({ code }) }],
          }),
        },
        preview_order: { execute: async () => ({ content: [] }) },
      } as unknown as ToolSet);
      const call = (name: string, input: object) =>
        g.tools[name]!.execute!(
          input as never,
          { toolCallId: "c", messages: [] } as never,
        ) as Promise<{
          content: { text: string }[];
        }>;
      await call("place_order", { confirmation_id: "a" });
      const first = await call("preview_order", {});
      expect(first.content.length === 0).toBe(allowed);
      await call("place_order", { confirmation_id: "b" });
      const second = await call("preview_order", { n: 2 });
      expect(JSON.parse(second.content[0]!.text).code).toBe("ALREADY_PREVIEWED");
      expect(g.stopTools).toBe(true);
    },
  );
});
