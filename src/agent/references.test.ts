import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import {
  conversationState,
  openerOf,
  recentOpeners,
  referenceNote,
  resolveReference,
  stateNote,
} from "./context";

let n = 0;
type Part = UIMessage["parts"][number];
const user = (text: string): UIMessage => ({
  id: `u${++n}`,
  role: "user",
  parts: [{ type: "text", text }],
});
const tool = (toolName: string, input: object, structuredContent: object): Part =>
  ({
    type: "dynamic-tool",
    toolName,
    toolCallId: `c${++n}`,
    state: "output-available",
    input,
    output: { content: [], structuredContent },
  }) as unknown as Part;
const assistant = (text: string, ...tools: Part[]): UIMessage => ({
  id: `a${++n}`,
  role: "assistant",
  parts: [...tools, { type: "text", text }],
});

const R = { restaurant_id: "R109", name: "Urban Junction 109" };
const PAV = { dish_id: "D1", name: "Pav Bhaji (Special)", price_rupees: 138, spice_level: 3 };
const DOSA = { dish_id: "D2", name: "Mysore Masala Dosa", price_rupees: 272, spice_level: 4 };
const RICE = { dish_id: "D3", name: "Schezwan Fried Rice", price_rupees: 286, spice_level: 5 };
const IDLI = { dish_id: "D4", name: "Idli Sambar", price_rupees: 120, spice_level: 1 };

const search = tool(
  "search_restaurants",
  { spice_min: 3, max_price: 266 },
  {
    restaurants: [
      { restaurant_id: "R085", name: "Sweet Corner 85", matching_dishes: [DOSA] },
      { ...R, matching_dishes: [PAV] },
      { restaurant_id: "R019", name: "Royal Co 19", matching_dishes: [RICE] },
    ],
  },
);
const list = () =>
  assistant(
    "Teekhe options:\n1. Sweet Corner 85 – Mysore Masala Dosa | ₹272\n2. Urban Junction 109 – Pav Bhaji (Special) | ₹138\n3. Royal Co 19 – Schezwan Fried Rice | ₹286\nKaunsa?",
    search,
  );
const cartWith = (...items: { d: typeof PAV; q: number }[]) =>
  tool(
    "add_to_cart",
    { dish_id: items.at(-1)!.d.dish_id },
    {
      restaurant: R,
      items: items.map(({ d, q }) => ({ ...d, unit_price_rupees: d.price_rupees, quantity: q })),
    },
  );
/** After the user picked Pav Bhaji: list → pick → cart with 1 pav bhaji. */
const withPav = (q = 1) => [
  user("kuch teekha 300 tak"),
  list(),
  user("doosra wala"),
  assistant("Pav Bhaji add ho gaya.", cartWith({ d: PAV, q })),
];
const resolve = (...ms: UIMessage[]) => resolveReference(ms);

describe("conversationState", () => {
  it("tracks the cart, last dish, list, filters and shown dishes from tool results", () => {
    const s = conversationState(withPav(2));
    expect(s.cart?.items).toEqual([expect.objectContaining({ dishId: "D1", quantity: 2 })]);
    expect(s.lastDish?.name).toBe("Pav Bhaji (Special)");
    expect(s.lists).toHaveLength(1);
    expect(s.lastFilters).toEqual({ spice_min: 3, max_price: 266 });
    expect(s.shownDishIds.sort()).toEqual(["D1", "D2", "D3"]);
    expect(stateNote(s)).toMatch(/cart at Urban Junction 109: 2× Pav Bhaji \(Special\) \(D1\)/);
  });

  it("an active summary is dropped by a later cart change", () => {
    const prev = tool(
      "preview_order",
      {},
      { total_rupees: 164.9, items: [{ ...PAV, quantity: 1 }] },
    );
    const shown = conversationState([...withPav(), user("preview"), assistant("₹164.90", prev)]);
    expect(shown.preview).toEqual({ total: 164.9, items: "1× Pav Bhaji (Special)" });
    const changed = conversationState([
      ...withPav(),
      user("preview"),
      assistant("₹164.90", prev),
      user("do kar do"),
      assistant("ok", cartWith({ d: PAV, q: 2 })),
    ]);
    expect(changed.preview).toBeNull();
  });
});

describe("resolveReference", () => {
  it.each([
    ["doosra wala", "D1"],
    ["the second one", "D1"],
    ["last wala", "D3"],
    ["third", "D3"],
  ])("pick: %s → %s", (text, id) => {
    const r = resolve(user("kuch teekha"), list(), user(text));
    expect(r).toMatchObject({ kind: "pick", pick: { kind: "pick", option: { dishId: id } } });
  });

  it.each([
    ["do kar do", 2],
    ["make it two", 2],
    ["teen", 3],
    ["3", 3],
    ["ek aur", 2],
    ["one more", 2],
    ["double kar do", 2],
    ["double it", 2],
  ])("quantity: %s → %s", (text, q) => {
    const r = resolve(...withPav(1), user(text));
    expect(r).toEqual({
      kind: "quantity",
      dish: expect.objectContaining({ dishId: "D1" }),
      quantity: q,
    });
    expect(referenceNote(r!)).toContain(`dish_id D1) to ${q}`);
  });

  it("quantity is capped at 20", () => {
    expect(resolve(...withPav(15), user("double kar do"))).toMatchObject({ quantity: 20 });
  });

  it.each(["hata do", "remove it", "ye nahi chahiye"])("remove: %s", (text) => {
    expect(resolve(...withPav(), user(text))).toMatchObject({
      kind: "remove",
      dish: { dishId: "D1" },
    });
  });

  it.each([
    ["do kar do", "quantity"],
    ["hata do", "remove"],
  ])("ambiguous %s with two items in the cart → one question naming both", (text, about) => {
    const two = [
      ...withPav(),
      user("idli bhi"),
      assistant("ok", cartWith({ d: PAV, q: 1 }, { d: IDLI, q: 1 })),
    ];
    const r = resolve(...two, user(text));
    expect(r).toEqual({
      kind: "ambiguous",
      about,
      options: ["Idli Sambar", "Pav Bhaji (Special)"],
    });
    expect(referenceNote(r!)).toMatch(/Ask exactly one short question naming both/);
  });

  it.each([
    ["isse sasta", null, "max_price 137"],
    ["something cheaper", null, "max_price 137"],
    ["200 ke andar", 200, "under ₹200 total"],
    ["under 200", 200, "under ₹200 total"],
  ])("cheaper: %s", (text, maxTotal, note) => {
    const r = resolve(...withPav(), user(text));
    expect(r).toMatchObject({ kind: "cheaper", maxTotal });
    expect(referenceNote(r!)).toContain(note);
  });

  it.each([
    ["thoda kam teekha wala hai kya?", "less", "spice_max 2"],
    ["something less spicy", "less", "spice_max 2"],
    ["aur teekha chahiye", "more", "spice_min 4"],
    ["make it spicier", "more", "spice_min 4"],
  ])("spice: %s", (text, direction, note) => {
    const r = resolve(...withPav(), user(text));
    expect(r).toMatchObject({ kind: "spice", direction, dish: { dishId: "D1" } });
    expect(referenceNote(r!)).toContain(note);
    expect(referenceNote(r!)).toContain("get_menu R109");
  });

  it("a fresh spicy request is not a reference (the lexicon handles it)", () => {
    expect(resolve(user("kuch teekha khana hai"))).toBeNull();
    expect(resolve(user("something spicy under 300"))).toBeNull();
  });

  it.each(["theek hai wahi", "ok that one", "haan ye", "same"])(
    "that: %s → the one dish Genie just offered (swap, keeping quantity)",
    (text) => {
      const menu = tool(
        "get_menu",
        { restaurant_id: "R109" },
        { restaurant: R, dishes: [PAV, IDLI] },
      );
      const r = resolve(
        ...withPav(2),
        user("kam teekha?"),
        assistant("Haan, Idli Sambar (spice 1) hai, ₹120. Wahi le loon?", menu),
        user(text),
      );
      expect(r).toMatchObject({ kind: "that", dish: { dishId: "D4" }, swapFor: { dishId: "D1" } });
      expect(referenceNote(r!)).toMatch(
        /set Pav Bhaji \(Special\) \(dish_id D1\) to 0 and add Idli Sambar with quantity 2/,
      );
    },
  );

  it("that, with two dishes just offered → ambiguous", () => {
    const menu = tool(
      "get_menu",
      { restaurant_id: "R109" },
      { restaurant: R, dishes: [IDLI, DOSA] },
    );
    const r = resolve(
      ...withPav(),
      user("kam teekha?"),
      assistant("Idli Sambar ya Mysore Masala Dosa?", menu),
      user("wahi"),
    );
    expect(r).toMatchObject({ kind: "ambiguous", about: "that" });
  });

  it.each(["aur options dikhao", "show more", "kuch aur"])(
    "more: %s excludes what was shown",
    (text) => {
      const r = resolve(user("kuch teekha"), list(), user(text));
      expect(r).toMatchObject({ kind: "more", filters: { spice_min: 3 } });
      expect(referenceNote(r!)).toContain("D1");
    },
  );

  it.each(["pehle wale options", "go back"])("back: %s → the previous list", (text) => {
    const second = assistant(
      "Sweet:\n1. Sweet Corner 85 – Gulab Jamun | ₹120\n2. Royal Co 19 – Rasmalai | ₹150",
      tool("search_restaurants", { cuisine: "Desserts" }, { restaurants: [] }),
    );
    const r = resolve(user("kuch teekha"), list(), user("meetha?"), second, user(text));
    expect(r).toMatchObject({ kind: "back" });
    expect(referenceNote(r!)).toContain("1. Sweet Corner 85 – Mysore Masala Dosa");
  });

  it.each(["same as last time", "pichli baar wala", "my usual"])("usual: %s", (text) => {
    expect(resolve(user(text))).toEqual({ kind: "usual" });
  });

  it.each([
    ["hum 4 log hain", 4],
    ["for 3 people", 3],
    ["teen logon ke liye", 3],
  ])("group: %s → never multiply silently", (text, people) => {
    const r = resolve(user(text));
    expect(r).toEqual({ kind: "group", people });
    expect(referenceNote(r!)).toMatch(/Don't multiply quantities silently/);
  });

  it("ordinary requests and confirmations are not references", () => {
    for (const t of ["haan", "cod karna", "paneer under 250", "yes place it"]) {
      expect(resolve(...withPav(), user(t))).toBeNull();
    }
  });
});

describe("brief 2 §3 table: every row, English and Hinglish", () => {
  it.each([
    ["pehla wala", "D2"],
    ["first one", "D2"],
    ["beech wala", "D1"],
    ["the middle one", "D1"],
    ["upar wala", "D2"],
    ["the top one", "D2"],
    ["teesra", "D3"],
    ["last one", "D3"],
  ])("pick: %s → %s", (text, id) => {
    expect(resolve(user("kuch teekha"), list(), user(text))).toMatchObject({
      kind: "pick",
      pick: { option: { dishId: id } },
    });
  });

  it("the middle of an even list is asked about, never guessed", () => {
    const four = assistant(
      "1. A – Dosa | ₹1\n2. B – Pav | ₹2\n3. C – Rice | ₹3\n4. D – Idli | ₹4\nKaunsa?",
      search,
    );
    const r = resolve(user("kuch teekha"), four, user("beech wala"));
    expect(r).toMatchObject({ kind: "pick", pick: { kind: "out_of_range" } });
    expect(referenceNote(r!)).toMatch(/no single middle/);
  });

  it.each(["ye", "wo", "isko", "usko", "that one", "same one"])(
    "that: %s → the one dish just offered",
    (text) => {
      const menu = tool("get_menu", { restaurant_id: "R109" }, { restaurant: R, dishes: [IDLI] });
      const r = resolve(
        ...withPav(),
        user("kam teekha?"),
        assistant("Idli Sambar hai, ₹120. Chalega?", menu),
        user(text),
      );
      expect(r).toMatchObject({ kind: "that", dish: { dishId: "D4" } });
    },
  );

  it.each(["nahi chahiye ye", "cancel this one", "isko hata do"])("remove: %s", (text) => {
    expect(resolve(...withPav(), user(text))).toMatchObject({
      kind: "remove",
      dish: { dishId: "D1" },
    });
  });

  it.each(["kam budget mein", "thoda sasta dikhao"])("cheaper: %s", (text) => {
    expect(resolve(...withPav(), user(text))).toMatchObject({ kind: "cheaper" });
  });

  it.each([
    ["zyada masaledar", "more"],
    ["less spicy please", "less"],
  ])("spice: %s", (text, direction) => {
    expect(resolve(...withPav(), user(text))).toMatchObject({ kind: "spice", direction });
  });

  it.each(["kuch aur dikhao", "something else"])("more: %s", (text) => {
    expect(resolve(user("kuch teekha"), list(), user(text))).toMatchObject({ kind: "more" });
  });

  it.each(["wapas", "pichla wala"])("back: %s", (text) => {
    const second = assistant(
      "Sweet:\n1. Sweet Corner 85 – Gulab Jamun | ₹120\n2. Royal Co 19 – Rasmalai | ₹150",
      tool("search_restaurants", { cuisine: "Desserts" }, { restaurants: [] }),
    );
    expect(resolve(user("kuch teekha"), list(), user("meetha?"), second, user(text))).toMatchObject(
      {
        kind: "back",
      },
    );
  });

  it.each(["wahi jo pichli baar", "usual please"])("usual: %s", (text) => {
    expect(resolve(user(text))).toEqual({ kind: "usual" });
  });

  it.each([
    ["for two", 2],
    ["do logon ke liye", 2],
  ])("group: %s", (text, people) => {
    expect(resolve(user(text))).toEqual({ kind: "group", people });
  });

  it("family ke liye: a group of unknown size → ask, never multiply", () => {
    const r = resolve(user("family ke liye kuch"));
    expect(r).toMatchObject({ kind: "group" });
    expect(referenceNote(r!)).toMatch(/Don't multiply quantities silently/);
  });
});

describe("openers", () => {
  it("takes the acknowledgement each recent reply opened with", () => {
    expect(openerOf("Done! Pav Bhaji added.")).toBe("done");
    expect(openerOf("Theek hai, ye lo")).toBe("theek hai");
    expect(openerOf("Got it. Here are three")).toBe("got it");
    expect(
      recentOpeners([assistant("Sure, here you go"), user("x"), assistant("Accha, dekhte hain")]),
    ).toEqual(["sure", "accha"]);
  });

  it("keeps only the last three", () => {
    const ms = ["Achha", "Sure", "Theek hai", "Got it"].flatMap((t) => [user("x"), assistant(t)]);
    expect(recentOpeners(ms)).toEqual(["sure", "theek hai", "got it"]);
  });
});
