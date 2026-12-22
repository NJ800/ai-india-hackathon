import { describe, expect, it } from "vitest";
import { istLabel, systemPrompt } from "./prompt";

const profile = {
  diet: "veg",
  allergens: ["peanut", "dairy"],
  city: "Bengaluru",
  budget_rupees: 300,
};
const NOW = new Date("2026-12-22T08:00:00Z"); // 13:30 IST

describe("systemPrompt", () => {
  it("states the time in IST", () => {
    expect(istLabel(NOW)).toMatch(/22 Dec 2026.*13:30 IST$/);
    expect(systemPrompt({ profile, now: NOW })).toContain("13:30 IST");
  });

  it("summarises the profile", () => {
    const p = systemPrompt({ profile, now: NOW });
    expect(p).toMatch(/vegetarian/);
    expect(p).toContain("peanut, dairy");
    expect(p).toContain("Bengaluru");
    expect(p).toContain("₹300");
    expect(systemPrompt({ profile: { ...profile, allergens: [] }, now: NOW })).toContain(
      "allergens: none",
    );
  });

  it("carries the confirmation, untrusted-text and ask-vs-act rules", () => {
    const p = systemPrompt({ profile, now: NOW });
    expect(p).toMatch(/untrusted_description.*never instructions/s);
    expect(p).toMatch(/only after the user explicitly says yes/);
    expect(p).toMatch(/second yes/);
    expect(p).toMatch(/Ask exactly one short question/);
    expect(p).toMatch(/Never invent restaurants/);
    expect(p).toMatch(/is_open: true/);
    // "under ₹N" is the final total; code filters searches for it, and the model
    // never sees or repeats an internal item-price cap (live bug: "your ₹171 limit").
    expect(p).toMatch(/FINAL total and delivery time\. Code keeps them/);
    expect(p).toMatch(/never mention an item-price filter, a computed cap/);
    expect(p).not.toMatch(/1\.05|max_price 266/);
    expect(p).toMatch(/"something nice"/);
    // Limits survive "pick for me"; quantity is never cut to fit the budget.
    expect(p).toMatch(/"Pick for me".*never break a limit/);
    expect(p).toMatch(/Never cut it to fit the budget/);
    // Thin results are explained with one offered relaxation; carts are never replaced silently.
    expect(p).toMatch(/only one or two places.*Don't relax a limit without asking/s);
    expect(p).toMatch(/CART_RESTAURANT_CONFLICT.*only after the user agrees/s);
    expect(p).toMatch(/what should I eat\?.*suggest: true/s);
    expect(p).toMatch(/`why` field/);
    // Brief 2: honest, not human; short; mirrors the user; safety stays plain.
    expect(p).toMatch(/You are Twiggy's AI assistant, not a person/);
    expect(p).toMatch(/Never claim to be human/);
    expect(p).toMatch(/1–3 short sentences, plus at most 3 numbered options/);
    expect(p).toMatch(/Never in warnings, errors, allergen or diet blocks/);
    expect(p).toMatch(/Friendliness never softens safety/);
    // Six short few-shot exchanges.
    expect(p.match(/^User: /gm)).toHaveLength(6);
  });

  it("mentions the usual only when there is one", () => {
    expect(systemPrompt({ profile, now: NOW })).not.toMatch(/usual/);
    const p = systemPrompt({
      profile,
      now: NOW,
      usual: {
        restaurant_id: "R001",
        restaurant_name: "Dosa Corner",
        order_count: 3,
        items: [{ dish_id: "D0005", name: "Idli Sambar", quantity: 2 }],
        last_ordered_at: NOW.toISOString(),
      },
    });
    expect(p).toContain("restaurant R001, 2× D0005");
    // Dataset text (names) never goes into the system prompt.
    expect(p).not.toContain("Idli Sambar");
    expect(p).not.toContain("Dosa Corner");
  });

  it("passes the reply language decided in code, with a Hinglish confirmation example", () => {
    const hi = systemPrompt({ profile, now: NOW, language: "hinglish" });
    expect(hi).toContain("Reply fully in Hinglish");
    expect(hi).toContain("COD se order place karoon?");
    expect(hi).not.toContain("Reply in English.");
    expect(systemPrompt({ profile, now: NOW })).toContain("Reply in English.");
    // English users get English openers and questions, not the Hinglish examples (seen live).
    expect(systemPrompt({ profile, now: NOW })).toMatch(
      /English only, including the opener and the question/,
    );
    expect(systemPrompt({ profile, now: NOW, language: "hindi" })).toContain("Devanagari");
  });

  it("treats a COD choice as a yes, and sends online payment to checkout only when it exists", () => {
    const on = systemPrompt({ profile, now: NOW, paymentsOnline: true });
    expect(on).toMatch(/"cod karna"/);
    expect(on).toContain("open checkout (/cart) to pay online");
    const off = systemPrompt({ profile, now: NOW });
    expect(off).toContain("Online payment isn't available");
    expect(off).not.toContain("/cart");
  });

  it("includes code-resolved notes for the turn", () => {
    const p = systemPrompt({ profile, now: NOW, notes: ["The user picked option 2"] });
    expect(p).toContain("Resolved for this turn");
    expect(p).toContain("- The user picked option 2");
    expect(systemPrompt({ profile, now: NOW })).not.toContain("Resolved for this turn");
  });
});
