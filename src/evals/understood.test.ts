import { describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { HINGLISH_INTENTS } from "./hinglish-intents";
import { understoodCorrectly, unexplainedRupees } from "./understood";

describe("understoodCorrectly", () => {
  it("reads every dataset and Hinglish intent's stated limits", () => {
    const all = [...loadDataset().intents, ...HINGLISH_INTENTS];
    const misses = all.map((i) => ({ id: i.id, ...understoodCorrectly(i) })).filter((r) => !r.ok);
    expect(misses).toEqual([]);
  });
  it("a wrong reading is reported", () => {
    expect(
      understoodCorrectly({ text: "something under 300", expect: { max_total: 250 } }).ok,
    ).toBe(false);
  });
});

describe("unexplainedRupees", () => {
  const turn = (user: string, reply: string, data: unknown = {}) => ({
    user,
    reply,
    tools: [{ name: "search_restaurants", input: { max_price: 171 }, ok: true, data }],
  });
  it("flags a figure the user never saw come from anywhere (the ₹171 leak)", () => {
    // max_price 171 is in the tool INPUT the model chose, so it counts as known…
    // …but a figure in no input, output or user text is a leak.
    expect(
      unexplainedRupees([
        turn("under 200", "Here's ₹92, within your ₹163 limit", { price_rupees: 92 }),
      ]),
    ).toEqual([163]);
  });
  it("user numbers, prices, totals and the profile budget are fine", () => {
    const t = turn(
      "200 ke andar",
      "Chowmein ₹305.60 ka padega, aapne ₹200 bola tha. Budget ₹500.",
      {
        total_rupees: 305.6,
      },
    );
    expect(unexplainedRupees([t], 500)).toEqual([]);
  });
});
