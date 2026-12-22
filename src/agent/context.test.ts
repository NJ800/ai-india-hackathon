import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { offeredOptions, parsePickNumber, pickNote, resolvePick } from "./context";

let n = 0;
const user = (text: string): UIMessage => ({
  id: `u${++n}`,
  role: "user",
  parts: [{ type: "text", text }],
});

const SEARCH = {
  restaurants: [
    {
      restaurant_id: "R085",
      name: "Sweet Corner 85",
      matching_dishes: [{ dish_id: "D1", name: "Mysore Masala Dosa (Regular)" }],
    },
    {
      restaurant_id: "R109",
      name: "Urban Junction 109",
      matching_dishes: [
        { dish_id: "D2", name: "Pav Bhaji (Special)" },
        { dish_id: "D2b", name: "Pav Bhaji" },
      ],
    },
    {
      restaurant_id: "R019",
      name: "Royal Co 19",
      matching_dishes: [{ dish_id: "D3", name: "Schezwan Fried Rice" }],
    },
  ],
};

const listReply = (): UIMessage => ({
  id: `a${++n}`,
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "search_restaurants",
      toolCallId: `c${n}`,
      state: "output-available",
      input: {},
      output: { content: [], structuredContent: SEARCH },
    } as unknown as UIMessage["parts"][number],
    {
      type: "text",
      text: "Teekha khane ke liye:\n\n1. Sweet Corner 85 – Mysore Masala Dosa (Regular) | ₹272\n2. Urban Junction 109 – Pav Bhaji (Special) | ₹138\n3. Royal Co 19 – Schezwan Fried Rice | ₹286\n\nKaunsa add karoon?",
    },
  ],
});

describe("parsePickNumber", () => {
  it.each([
    ["5", 5],
    ["2", 2],
    ["option 2", 2],
    ["number 3 wala", 3],
    ["doosra", 2],
    ["doosra wala", 2],
    ["pehla wala", 1],
    ["teesra", 3],
    ["paanchwa", 5],
    ["second one", 2],
    ["the second one please", 2],
    ["last wala", Number.POSITIVE_INFINITY],
    ["aakhri", Number.POSITIVE_INFINITY],
  ] as const)("%s → %s", (t, v) => expect(parsePickNumber(t)).toBe(v));

  it.each([
    "2 aur 3",
    "add paneer",
    "cod karna",
    "haan",
    "0",
    "I want 2 plates of something else entirely",
  ])("%s → null", (t) => expect(parsePickNumber(t)).toBeNull());
});

describe("resolvePick", () => {
  it("maps each numbered line to the real dish (longest name, restaurant on the line)", () => {
    const { count, options } = offeredOptions([user("kuch teekha"), listReply()]);
    expect(count).toBe(3);
    expect(options.map((o) => o.dishId)).toEqual(["D1", "D2", "D3"]);
  });

  it.each([
    ["2", "D2"],
    ["doosra wala", "D2"],
    ["pehla", "D1"],
    ["last wala", "D3"],
    ["3", "D3"],
  ])("'%s' picks %s", (t, dish) => {
    const p = resolvePick([user("kuch teekha"), listReply(), user(t)]);
    expect(p).toMatchObject({ kind: "pick", option: { dishId: dish } });
  });

  it("'5' with only 3 options is out of range, and the note says to ask instead of guessing", () => {
    const p = resolvePick([user("kuch teekha"), listReply(), user("5")]);
    expect(p).toEqual({ kind: "out_of_range", n: 5, count: 3 });
    expect(pickNote(p!)).toMatch(/only 3 options\. Don't guess/);
  });

  it("no list shown, or not a pick → null", () => {
    expect(resolvePick([user("2")])).toBeNull();
    expect(resolvePick([user("x"), listReply(), user("cod karna")])).toBeNull();
  });

  it("the note names the dish id and restaurant", () => {
    const p = resolvePick([user("x"), listReply(), user("2")])!;
    expect(pickNote(p)).toBe(
      "The user picked option 2 from your last list: Pav Bhaji (Special) (dish_id D2) at Urban Junction 109 (R109). Use exactly this dish.",
    );
  });
});
