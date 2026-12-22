import type { TextStreamPart, ToolSet } from "ai";
import { describe, expect, it } from "vitest";
import { FALLBACK, replyFallback, withTurnGuards } from "./turn-guard";

type Part = TextStreamPart<ToolSet>;

async function run(parts: Part[]): Promise<string> {
  const ts = replyFallback("english")({ tools: {}, stopStream: () => {} } as never);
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

describe("replyFallback", () => {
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
