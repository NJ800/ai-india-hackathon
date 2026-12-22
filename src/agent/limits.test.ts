import type { ToolSet, UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { conversationLimits, limitsNote, overCapQuestion, withConversationLimits } from "./limits";

let n = 0;
const user = (text: string): UIMessage => ({
  id: `u${++n}`,
  role: "user",
  parts: [{ type: "text", text }],
});
const say = (text: string, ...parts: UIMessage["parts"]): UIMessage => ({
  id: `a${++n}`,
  role: "assistant",
  parts: [...parts, { type: "text", text }],
});
const refusalPart = (total: number) =>
  ({
    type: "dynamic-tool",
    toolName: "preview_order",
    toolCallId: `c${++n}`,
    state: "output-available",
    input: {},
    output: {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            code: "LIMIT_EXCEEDED",
            message: "x",
            details: { total_rupees: total },
          }),
        },
      ],
    },
  }) as unknown as UIMessage["parts"][number];

describe("conversationLimits", () => {
  it("keeps the user's cap for the whole conversation, latest statement wins", () => {
    const msgs = [
      user("kuch dairy free khana dikhao 200 ke andar"),
      say("options"),
      user("ek kaaam karo chowmein khia do"),
    ];
    expect(conversationLimits(msgs)).toEqual({
      priceCap: 200,
      maxEta: null,
      acceptedTotal: null,
      quantityRaised: false,
    });
    expect(conversationLimits([...msgs, say("?"), user("₹400 tak chalega")]).priceCap).toBe(400);
    expect(conversationLimits([...msgs, say("?"), user("koi limit nahi")]).priceCap).toBeNull();
    expect(conversationLimits([user("30 min mein aa jaye")]).maxEta).toBe(30);
  });

  it("a yes right after the over-limit question accepts that total, nothing else does", () => {
    const base = [user("chowmein 200 ke andar"), say("Chalega?", refusalPart(305.6))];
    expect(conversationLimits([...base, user("chalega")]).acceptedTotal).toBe(305.6);
    expect(conversationLimits([...base, user("haan")]).acceptedTotal).toBe(305.6);
    expect(conversationLimits([...base, user("kuch aur dikhao")]).acceptedTotal).toBeNull();
    expect(conversationLimits([user("haan")]).acceptedTotal).toBeNull();
  });
});

describe("overCapQuestion", () => {
  it("asks in the user's language, in their terms", () => {
    expect(overCapQuestion("hinglish", "Chowmein", 305.6, 200)).toBe(
      "Chowmein ₹305.60 ka padega, aapne ₹200 bola tha. Chalega, ya ₹200 ke andar kuch aur dikhaun?",
    );
    expect(overCapQuestion("english", "Chowmein", 305.6, 200)).toMatch(/you said under ₹200/);
  });
});

describe("withConversationLimits", () => {
  const calls: Record<string, unknown>[] = [];
  const preview = (total: number, eta = 30) => ({
    content: [],
    structuredContent: {
      total_rupees: total,
      eta_min: eta,
      items: [{ name: "Veg Hakka Noodles (Combo)" }],
    },
  });
  const tools = (total: number, eta = 30) =>
    ({
      search_restaurants: {
        execute: async (i: Record<string, unknown>) => (
          calls.push(i),
          { content: [], structuredContent: { restaurants: [{ matching_dishes: [] }] } }
        ),
      },
      preview_order: { execute: async () => preview(total, eta) },
    }) as unknown as ToolSet;
  const run = (t: ToolSet, name: string, input: object = {}) =>
    t[name]!.execute!(input as never, { toolCallId: "c", messages: [] } as never) as Promise<{
      isError?: boolean;
      content: { text: string }[];
    }>;

  it("filters searches for the user's cap and time, never above them", async () => {
    calls.length = 0;
    const t = withConversationLimits(tools(150), [user("200 ke andar, 30 min mein")], "hinglish");
    await run(t, "search_restaurants", { dish_query: "chowmein", max_price: 457 });
    await run(t, "search_restaurants", { max_price: 100, max_eta_min: 20 });
    expect(calls).toEqual([
      { dish_query: "chowmein", max_price: 171, max_eta_min: 30 },
      { max_price: 100, max_eta_min: 20 },
    ]);
  });

  it("an over-cap summary is not shown silently: it returns the question to ask", async () => {
    const msgs = [
      user("kuch dairy free 200 ke andar"),
      say("…"),
      user("ek kaaam karo chowmein khia do"),
    ];
    const r = await run(withConversationLimits(tools(305.6), msgs, "hinglish"), "preview_order");
    expect(r.isError).toBe(true);
    const j = JSON.parse(r.content[0]!.text);
    expect(j.code).toBe("LIMIT_EXCEEDED");
    expect(j.message).toContain(
      "Veg Hakka Noodles (dairy-free ✓) ₹305.60 ka padega, aapne ₹200 bola tha. Chalega",
    );
    // Within the cap: shown as is.
    expect(
      (await run(withConversationLimits(tools(180), msgs, "hinglish"), "preview_order")).isError,
    ).toBeUndefined();
  });

  it("after the user accepts, the same total goes through; a higher one doesn't", async () => {
    const msgs = [user("200 ke andar"), say("Chalega?", refusalPart(305.6)), user("chalega")];
    expect(
      (await run(withConversationLimits(tools(305.6), msgs, "hinglish"), "preview_order")).isError,
    ).toBeUndefined();
    expect(
      (await run(withConversationLimits(tools(400), msgs, "hinglish"), "preview_order")).isError,
    ).toBe(true);
  });

  it("a quantity the user raised after the cap is not asked about again; a new cap resets it", async () => {
    const msgs = [
      user("kuch teekha 300 tak"),
      say("1. …"),
      user("doosra wala"),
      say("…"),
      user("do kar do"),
    ];
    expect(conversationLimits(msgs).quantityRaised).toBe(true);
    expect(
      (await run(withConversationLimits(tools(420), msgs, "hinglish"), "preview_order")).isError,
    ).toBeUndefined();
    expect(limitsNote(conversationLimits(msgs))).toMatch(/raised the quantity themselves/);
    const again = [...msgs, say("…"), user("nahi, 300 ke andar hi rakho")];
    expect(conversationLimits(again).quantityRaised).toBe(false);
    expect(
      (await run(withConversationLimits(tools(420), again, "hinglish"), "preview_order")).isError,
    ).toBe(true);
  });

  it("time limit too", async () => {
    const r = await run(
      withConversationLimits(tools(150, 45), [user("30 min mein chahiye")], "english"),
      "preview_order",
    );
    expect(JSON.parse(r.content[0]!.text).details).toMatchObject({
      eta_min: 45,
      user_limit_min: 30,
    });
  });

  it("a named dish over the cap is shown with its total and the question, never hidden", async () => {
    const seen: Record<string, unknown>[] = [];
    const noodles = { name: "Veg Hakka Noodles (Combo)", price_rupees: 272 };
    const t = withConversationLimits(
      {
        search_restaurants: {
          execute: async (i: Record<string, unknown>) => {
            seen.push(i);
            const hit = i.max_price === undefined;
            return {
              content: [],
              structuredContent: { restaurants: hit ? [{ matching_dishes: [noodles] }] : [] },
            };
          },
        },
      } as unknown as ToolSet,
      [user("kuch dairy free 200 ke andar"), say("…"), user("ek kaaam karo chowmein khia do")],
      "hinglish",
    );
    // The model passing the user's own number as max_price changes nothing.
    const r = (await run(t, "search_restaurants", {
      dish_query: "chowmein",
      max_price: 200,
    })) as unknown as {
      structuredContent: { over_user_limit: { cheapest_total_rupees: number; note: string } };
    };
    expect(seen.map((i) => i.max_price)).toEqual([171, undefined]);
    expect(r.structuredContent.over_user_limit.cheapest_total_rupees).toBe(305.6);
    expect(r.structuredContent.over_user_limit.note).toContain(
      "Veg Hakka Noodles (dairy-free ✓) ₹305.60 ka padega, aapne ₹200 bola tha. Chalega, ya ₹200 ke andar kuch aur dikhaun?",
    );
    // Browsing (no dish named) stays inside the cap.
    seen.length = 0;
    await run(t, "search_restaurants", { cuisine: "Chinese" });
    expect(seen).toEqual([{ cuisine: "Chinese", max_price: 171 }]);
  });

  it("no limits stated: tools untouched", () => {
    const t = tools(999);
    expect(withConversationLimits(t, [user("paneer chahiye")], "hinglish")).toBe(t);
  });

  it("the note talks in the user's terms", () => {
    expect(limitsNote(conversationLimits([user("200 ke andar")]))).toMatch(/say "under your ₹200"/);
  });
});
