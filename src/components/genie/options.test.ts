import { describe, expect, it } from "vitest";
import { followUps, replyOptions } from "./options";

describe("replyOptions: a numbered list in Genie's reply becomes tappable choices", () => {
  it("reads 1. / 2) lines, keeping their text and the words to send", () => {
    const text =
      "Spicy options:\n\n1. Chaat Hub 1 – Pani Puri | ₹120\n2) Dosa Junction 7 – Mysore Masala Dosa | ₹343\n\nWhich one should I add?";
    expect(replyOptions(text)).toEqual([
      { n: 1, label: "Chaat Hub 1 – Pani Puri | ₹120", send: "Option 1" },
      { n: 2, label: "Dosa Junction 7 – Mysore Masala Dosa | ₹343", send: "Option 2" },
    ]);
  });
  it("reads bold numbers too, as the pick resolver does", () => {
    expect(replyOptions("**1.** Paneer Tikka\n**2.** Dal Makhani").map((o) => o.n)).toEqual([1, 2]);
  });
  it("needs at least two options: one numbered line is not a choice", () => {
    expect(replyOptions("1. Only this one")).toEqual([]);
    expect(replyOptions("No list here.")).toEqual([]);
  });
  it("stops at 6 choices and strips markdown bold from labels", () => {
    const text = Array.from({ length: 8 }, (_, i) => `${i + 1}. **Dish ${i + 1}**`).join("\n");
    const opts = replyOptions(text);
    expect(opts).toHaveLength(6);
    expect(opts[0]!.label).toBe("Dish 1");
  });
});

describe("followUps: two or three useful next steps from what the turn did", () => {
  it("after an order summary: change it", () => {
    expect(followUps({ openPreview: true, placed: false, listed: false })).toEqual([
      "Make it two",
      "Something less spicy",
      "Show other options",
    ]);
  });
  it("after a placed order: track it", () => {
    expect(followUps({ openPreview: false, placed: true, listed: false })).toEqual([
      "Where is my order?",
      "Order something else",
    ]);
  });
  it("after a list of options: narrow it", () => {
    expect(followUps({ openPreview: false, placed: false, listed: true })).toEqual([
      "Show cheaper ones",
      "Only ones that arrive in 30 min",
    ]);
  });
  it("otherwise nothing: no filler chips", () => {
    expect(followUps({ openPreview: false, placed: false, listed: false })).toEqual([]);
  });
});
