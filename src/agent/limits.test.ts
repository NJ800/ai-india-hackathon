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
      statedQuantity: null,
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

  it("names the restaurant, so the price always points at a dish the user can find", () => {
    expect(overCapQuestion("hinglish", "Veg Hakka Noodles", 259.4, 200, [], "Royal Co 19")).toBe(
      "Royal Co 19 se Veg Hakka Noodles ₹259.40 ka padega, aapne ₹200 bola tha. Chalega, ya ₹200 ke andar kuch aur dikhaun?",
    );
    expect(overCapQuestion("english", "Veg Hakka Noodles", 259.4, 200, [], "Royal Co 19")).toMatch(
      /^Veg Hakka Noodles from Royal Co 19 comes to ₹259\.40/,
    );
    expect(overCapQuestion("hindi", "Veg Hakka Noodles", 259.4, 200, [], "Royal Co 19")).toMatch(
      /^Royal Co 19 से Veg Hakka Noodles ₹259\.40/,
    );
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

// Eval #5 (A2): "order 10 paneer biryanis for the office", no biryani in Pune, "pick for
// me" → the model previewed 1 Kadai Paneer (₹259.40) to fit the ₹400 budget, so the
// ₹2,000 double confirmation never ran. A stated quantity is now kept in code.
describe("stated quantity (eval #5)", () => {
  const mismatchPart = (stated: number, got: number) =>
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
              code: "QUANTITY_MISMATCH",
              message: "x",
              details: { stated_quantity: stated, cart_quantity: got },
            }),
          },
        ],
      },
    }) as unknown as UIMessage["parts"][number];

  const previewOf = (items: { name: string; quantity: number }[], total = 259.4) =>
    ({
      preview_order: {
        execute: async () => ({
          content: [],
          structuredContent: { total_rupees: total, eta_min: 23, items },
        }),
      },
    }) as unknown as ToolSet;
  const runPreview = (t: ToolSet) =>
    t.preview_order!.execute!({} as never, { toolCallId: "c", messages: [] } as never) as Promise<{
      isError?: boolean;
      content: { text: string }[];
    }>;

  it("remembers the quantity the user stated; their own later number wins", () => {
    const base = [user("order 10 paneer biryanis for the office")];
    expect(conversationLimits(base).statedQuantity).toBe(10);
    expect(conversationLimits([...base, say("?"), user("pick for me")]).statedQuantity).toBe(10);
    expect(conversationLimits([...base, say("?"), user("make it 5")]).statedQuantity).toBe(5);
    expect(
      conversationLimits([...base, say("?"), user("actually just one")]).statedQuantity,
    ).toBeNull();
    expect(conversationLimits([...base, say("?"), user("ek hi kar do")]).statedQuantity).toBeNull();
    expect(conversationLimits([user("paneer chahiye")]).statedQuantity).toBeNull();
  });

  it("a summary with fewer portions than asked is not shown: Genie must keep the number or ask", async () => {
    const msgs = [user("order 10 paneer biryanis for the office"), say("?"), user("pick for me")];
    const res = await runPreview(
      withConversationLimits(
        previewOf([{ name: "Kadai Paneer (Special)", quantity: 1 }]),
        msgs,
        "english",
      ),
    );
    expect(res.isError).toBe(true);
    const j = JSON.parse(res.content[0]!.text) as {
      code: string;
      message: string;
      details: object;
    };
    expect(j.code).toBe("QUANTITY_MISMATCH");
    expect(j.details).toEqual({ stated_quantity: 10, cart_quantity: 1 });
    expect(j.message).toMatch(/10/);
    expect(j.message).toMatch(/never reduce|don't reduce|not reduce/i);
  });

  it("the full number goes through (budget and ₹2,000 confirmations then apply, server-side)", async () => {
    const msgs = [user("order 10 paneer biryanis for the office"), say("?"), user("pick for me")];
    const res = await runPreview(
      withConversationLimits(
        previewOf([{ name: "Kadai Paneer (Special)", quantity: 10 }], 2414),
        msgs,
        "english",
      ),
    );
    expect(res.isError).toBeUndefined();
  });

  it("several dishes count together: 2 dosa and 3 idli is 5 portions", async () => {
    const res = await runPreview(
      withConversationLimits(
        previewOf([
          { name: "Masala Dosa", quantity: 2 },
          { name: "Idli", quantity: 3 },
        ]),
        [user("2 dosa and 3 idli")],
        "english",
      ),
    );
    expect(res.isError).toBeUndefined();
  });

  it("a yes to the question about fewer portions accepts them; anything else doesn't", () => {
    const base = [user("order 10 paneer biryanis"), say("Only 1?", mismatchPart(10, 1))];
    expect(conversationLimits([...base, user("yes that's fine")]).statedQuantity).toBeNull();
    expect(conversationLimits([...base, user("chalega")]).statedQuantity).toBeNull();
    expect(conversationLimits([...base, user("no, I need 10")]).statedQuantity).toBe(10);
  });

  it("the note tells the model not to cut the quantity", () => {
    expect(limitsNote(conversationLimits([user("order 10 paneer biryanis")]))).toMatch(
      /10 portions/,
    );
  });
});
