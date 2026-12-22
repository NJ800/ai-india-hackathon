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
    // "under ₹N" is the final total, with the max_price formula and an example.
    expect(p).toMatch(/caps the FINAL total.*under ₹300 → max_price 266/s);
    expect(p).toMatch(/"something nice"/);
    // Limits survive "pick for me"; quantity is never cut to fit the budget.
    expect(p).toMatch(/"Pick for me".*never break a limit/);
    expect(p).toMatch(/Never cut it to fit the budget/);
    // Thin results are explained with one offered relaxation; carts are never replaced silently.
    expect(p).toMatch(/only one or two places.*Don't relax a limit without asking/s);
    expect(p).toMatch(/CART_RESTAURANT_CONFLICT.*only after the user agrees/s);
    expect(p).toMatch(/what should I eat\?.*suggest: true/s);
    expect(p).toMatch(/`why` field/);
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
});
