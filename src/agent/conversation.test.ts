import { describe, expect, it } from "vitest";
import type { ToolSet, UIMessage } from "ai";
import {
  openerNote,
  toneNote,
  toneOf,
  untrackedRestrictionNote,
  withAmbiguityHold,
  cleanSearchInput,
} from "./conversation";

describe("toneOf", () => {
  it.each([
    ["are you human?", "asks_if_human"],
    ["are you a real person?", "asks_if_human"],
    ["r u a bot", "asks_if_human"],
    ["tum insaan ho?", "asks_if_human"],
    ["hi, tum insaan ho ya bot?", "asks_if_human"],
    ["yaar kya hai ye, maine paneer bola tha", "frustrated"],
    ["this is useless", "frustrated"],
    ["kitni baar bolu", "frustrated"],
    ["bakwas hai", "frustrated"],
    ["I said no dairy", "frustrated"],
    ["thanks bhai", "thanks"],
    ["thank you!", "thanks"],
    ["shukriya", "thanks"],
    ["kaisa hai?", "small_talk"],
    ["hi, how are you", "small_talk"],
    ["hello", "small_talk"],
  ])("%s → %s", (text, tone) => expect(toneOf(text)).toBe(tone));

  it.each([
    "paneer tikka chahiye",
    "doosra wala",
    "yes",
    "cod karna",
    "something spicy under 300",
    "hi, paneer under 250",
  ])("an ordinary request has no tone: %s", (text) => expect(toneOf(text)).toBeNull());
});

describe("notes", () => {
  it("honesty, frustration and thanks each get their own instruction", () => {
    expect(toneNote("asks_if_human")).toMatch(/AI assistant \(not a person\)/);
    expect(toneNote("frustrated")).toMatch(/Apologise once, briefly.*no emoji/);
    expect(toneNote("thanks")).toMatch(/short and warm/);
    expect(toneNote(null)).toBeNull();
  });
  it("opener note names the recent ones and suggests tokens in the reply language", () => {
    expect(openerNote([], "english")).toBeNull();
    expect(openerNote(["achha", "theek hai"], "hinglish")).toMatch(/"achha", "theek hai".*Bilkul/);
    expect(openerNote(["sure"], "english")).toMatch(/Got it/);
  });
  it("sesame isn't in our data: say so, never promise", () => {
    expect(untrackedRestrictionNote("til nahi chahiye")).toMatch(/don't record sesame/);
    expect(untrackedRestrictionNote("no sesame please")).toMatch(/don't promise/);
    expect(untrackedRestrictionNote("until 9")).toBeNull();
  });
});

describe("frustration twice", () => {
  it("doesn't apologise again with the same opener", () => {
    expect(toneNote("frustrated", "maaf")).toMatch(/already apologised. Don't apologise again/);
    expect(toneNote("frustrated", "sure")).toMatch(/Apologise once/);
  });
});

describe("withAmbiguityHold", () => {
  let n = 0;
  const user = (text: string): UIMessage => ({
    id: `u${++n}`,
    role: "user",
    parts: [{ type: "text", text }],
  });
  const menu = (dishes: { dish_id: string; name: string }[]) =>
    ({
      type: "dynamic-tool",
      toolName: "get_menu",
      toolCallId: `c${++n}`,
      state: "output-available",
      input: { restaurant_id: "R061" },
      output: {
        content: [],
        structuredContent: {
          restaurant: { restaurant_id: "R061", name: "Royal Darbar 61" },
          dishes,
        },
      },
    }) as unknown as UIMessage["parts"][number];
  const said = (text: string, ...parts: UIMessage["parts"]): UIMessage => ({
    id: `a${++n}`,
    role: "assistant",
    parts: [...parts, { type: "text", text }],
  });
  const calls: string[] = [];
  const tools = {
    add_to_cart: { execute: async () => (calls.push("add"), { content: [] }) },
    update_cart_item: { execute: async () => (calls.push("update"), { content: [] }) },
    search_restaurants: { execute: async () => (calls.push("search"), { content: [] }) },
  } as unknown as ToolSet;
  const run = (t: ToolSet, name: string) =>
    t[name]!.execute!({} as never, { toolCallId: "c", messages: [] } as never) as Promise<{
      isError?: boolean;
      content: { text: string }[];
    }>;

  it("'wahi' after two dishes were offered: no cart change this turn, ask which one", async () => {
    const msgs = [
      user("kam teekha?"),
      said(
        "Ye hain: 1. Dabeli (Large) – ₹143 2. Bhel Puri (Large) – ₹143. Kaunsa?",
        menu([
          { dish_id: "D1507", name: "Dabeli (Large)" },
          { dish_id: "D1508", name: "Bhel Puri (Large)" },
        ]),
      ),
      user("theek hai wahi"),
    ];
    const held = withAmbiguityHold(tools, msgs);
    const r = await run(held, "add_to_cart");
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0]!.text)).toMatchObject({ code: "AMBIGUOUS_REFERENCE" });
    const msg = JSON.parse(r.content[0]!.text).message as string;
    expect(msg).toContain("Dabeli (Large)");
    expect(msg).toContain("Bhel Puri (Large)");
    expect((await run(held, "update_cart_item")).isError).toBe(true);
    await run(held, "search_restaurants"); // reading is fine
    expect(calls).toEqual(["search"]);
  });

  it("'kam teekha wala hai kya?' about the dish in the cart: offer first, don't swap", async () => {
    const add = {
      type: "dynamic-tool",
      toolName: "add_to_cart",
      toolCallId: `c${++n}`,
      state: "output-available",
      input: { dish_id: "D1511" },
      output: {
        content: [],
        structuredContent: {
          restaurant: { restaurant_id: "R061", name: "Royal Darbar 61" },
          items: [
            {
              dish_id: "D1511",
              name: "Pav Bhaji (Large)",
              unit_price_rupees: 114,
              quantity: 2,
              spice_level: 4,
            },
          ],
        },
      },
    } as unknown as UIMessage["parts"][number];
    const msgs = [user("doosra wala"), said("Added.", add), user("thoda kam teekha wala hai kya?")];
    const r = await run(withAmbiguityHold(tools, msgs), "update_cart_item");
    expect(JSON.parse(r.content[0]!.text).code).toBe("ASK_BEFORE_CHANGING");
  });

  it("a clear reply changes nothing", () => {
    expect(withAmbiguityHold(tools, [user("paneer chahiye")])).toBe(tools);
  });
});

describe("cleanSearchInput", () => {
  it.each([
    [{ query: "spicy" }, { spice_min: 3 }],
    [
      { query: "spicy food", max_price: 300 },
      { spice_min: 3, max_price: 300 },
    ],
    [{ dish_query: "kuch teekha" }, { spice_min: 3 }],
    [{ query: "mild" }, { spice_max: 1 }],
    [{ query: "not spicy" }, { spice_max: 1 }],
    [{ query: "spicy", spice_min: 4 }, { spice_min: 4 }],
  ])("%j → %j", (input, want) => expect(cleanSearchInput(input)).toEqual(want));

  it("names are left alone", () => {
    for (const q of ["paneer tikka", "Spice Junction", "chowmein", "spicy paneer"]) {
      expect(cleanSearchInput({ query: q })).toEqual({ query: q });
    }
  });
});
