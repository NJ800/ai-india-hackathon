import { describe, expect, it } from "vitest";
import {
  afterStepLabel,
  doneLabel,
  friendlyNote,
  hasReplyText,
  nameIndex,
  runningLabel,
  stepResult,
  stepStatus,
  type ToolPart,
} from "./steps";

const ok = (toolName: string, input: unknown, data: unknown, id = toolName): ToolPart => ({
  type: "dynamic-tool",
  toolName,
  toolCallId: id,
  state: "output-available",
  input,
  output: { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] },
});
const err = (toolName: string, input: unknown, code: string, message: string): ToolPart => ({
  type: "dynamic-tool",
  toolName,
  toolCallId: `${toolName}-err`,
  state: "output-available",
  input,
  output: { isError: true, content: [{ type: "text", text: JSON.stringify({ code, message }) }] },
});
const running = (toolName: string, input: unknown): ToolPart => ({
  type: "dynamic-tool",
  toolName,
  toolCallId: `${toolName}-run`,
  state: "input-available",
  input,
});

const search = ok(
  "search_restaurants",
  { spice_min: 3 },
  {
    restaurants: [
      {
        restaurant_id: "R001",
        name: "Chaat Hub 1",
        matching_dishes: [{ dish_id: "D0001", name: "Mysore Masala Dosa" }],
      },
    ],
  },
);
const names = nameIndex([search]);

describe("search labels", () => {
  it("say what is being looked for, from the real filters", () => {
    expect(
      runningLabel(running("search_restaurants", { spice_min: 3, max_price: 300 }), names, {
        diet: "veg",
      }),
    ).toBe("Looking for veg, spicy, dishes up to ₹300…");
    expect(
      runningLabel(running("search_restaurants", { dish_query: "dosa", max_eta_min: 30 }), names),
    ).toBe("Looking for dosa, within 30 min…");
  });
  it("fall back to a plain phrase with only adjectives or nothing", () => {
    expect(runningLabel(running("search_restaurants", { spice_min: 4 }), names)).toBe(
      "Finding spicy places near you…",
    );
    expect(runningLabel(running("search_restaurants", {}), names)).toBe("Finding places near you…");
  });
  it("count results with correct grammar", () => {
    expect(stepResult(search)).toBe("Found 1 restaurant");
    const two = ok("search_restaurants", {}, { restaurants: [{}, {}] });
    expect(stepResult(two)).toBe("Found 2 restaurants");
    expect(stepResult(ok("search_restaurants", {}, { restaurants: [] }))).toBe("No matches");
  });
});

describe("labels use names, never tool names or ids", () => {
  it("menu, cart and order steps", () => {
    expect(runningLabel(running("get_menu", { restaurant_id: "R001" }), names)).toBe(
      "Checking the menu at Chaat Hub 1…",
    );
    expect(runningLabel(running("add_to_cart", { dish_id: "D0001", quantity: 2 }), names)).toBe(
      "Adding 2× Mysore Masala Dosa to your cart…",
    );
    expect(runningLabel(running("view_cart", {}), names)).toBe("Checking your cart…");
    expect(runningLabel(running("preview_order", {}), names)).toBe("Preparing your order summary…");
    expect(runningLabel(running("place_order", {}), names)).toBe("Placing your order…");
    expect(runningLabel(running("track_order", {}), names)).toBe("Checking your order status…");
    expect(runningLabel(running("cancel_order", {}), names)).toBe("Cancelling your order…");
  });
  it("unknown ids still read naturally", () => {
    expect(runningLabel(running("get_menu", { restaurant_id: "R999" }), names)).toBe(
      "Checking the menu…",
    );
    expect(runningLabel(running("add_to_cart", { dish_id: "D9999" }), names)).toBe(
      "Adding a dish to your cart…",
    );
  });
  it("done labels are past tense", () => {
    expect(doneLabel(search, names)).toBe("Searched restaurants (spicy)");
    expect(doneLabel(ok("add_to_cart", { dish_id: "D0001" }, { item_count: 1 }), names)).toBe(
      "Added Mysore Masala Dosa",
    );
  });
});

describe("results and friendly errors", () => {
  const peanut = err(
    "add_to_cart",
    { dish_id: "D0010" },
    "ALLERGEN_CONFLICT",
    "Lemon Rice (D0010) can't be ordered: Contains peanut",
  );
  it("blocked dishes become a plain-language note, not an error code", () => {
    expect(stepStatus(peanut)).toBe("error");
    expect(stepResult(peanut)).toBe("Blocked: contains peanut");
    expect(friendlyNote(peanut, names)).toBe("Skipped Lemon Rice — it contains peanut.");
    const diet = err(
      "add_to_cart",
      { dish_id: "D0005" },
      "DIET_CONFLICT",
      "Chicken 65 (D0005) can't be ordered: Not allowed for a veg diet (dish is nonveg)",
    );
    expect(friendlyNote(diet, names)).toBe(
      "Skipped Chicken 65 — not allowed for a veg diet (dish is nonveg).",
    );
  });
  it("gate steps explain what is pending", () => {
    const second = err(
      "place_order",
      {},
      "SECOND_CONFIRMATION_REQUIRED",
      "Needs a second confirmation",
    );
    expect(stepResult(second)).toBe("Waiting for your second yes");
    expect(friendlyNote(second, names)).toBeNull();
    // An expected wait for the user's yes is amber "needs-yes", never a red failure.
    expect(stepStatus(second)).toBe("needs-yes");
    expect(stepStatus(err("place_order", {}, "USER_NOT_CONFIRMED", "Not placed"))).toBe(
      "needs-yes",
    );
    expect(stepStatus(err("place_order", {}, "PREVIEW_NOT_SHOWN", "Held"))).toBe("error");
  });
  it("cart, preview and order results", () => {
    expect(stepResult(ok("view_cart", {}, { item_count: 0, total_rupees: 0 }))).toBe("Empty");
    expect(stepResult(ok("view_cart", {}, { item_count: 1, total_rupees: 363 }))).toBe(
      "1 item · ₹363",
    );
    expect(
      stepResult(
        ok(
          "preview_order",
          {},
          { total_rupees: 2180.9, eta_min: 42, required_acknowledgements: ["over_budget"] },
        ),
      ),
    ).toBe("₹2,180.90 total · about 42 min · needs your OK: over your budget");
    expect(stepResult(ok("track_order", {}, { status: "OUT_FOR_DELIVERY" }))).toBe(
      "Out for delivery",
    );
    expect(
      stepResult(
        ok("get_menu", {}, { dishes: [{ allowed: true }, { allowed: true }, { allowed: false }] }),
      ),
    ).toBe("2 dishes you can order");
  });
  it("running steps", () => {
    expect(stepStatus(running("view_cart", {}))).toBe("running");
    expect(stepResult(running("view_cart", {}))).toBe("Working…");
  });
});

describe("hasReplyText", () => {
  it("is false for whitespace-only or tool-only replies", () => {
    expect(hasReplyText([search])).toBe(false);
    expect(hasReplyText([search, { type: "text", text: "  \n" }])).toBe(false);
    expect(hasReplyText([search, { type: "text", text: "Here you go" }])).toBe(true);
  });
});

describe("afterStepLabel (model is thinking after a finished step)", () => {
  it("says what the last step found, then what comes next", () => {
    expect(afterStepLabel(search, names)).toBe("Found 1 restaurant — choosing…");
    expect(afterStepLabel(ok("search_restaurants", {}, { restaurants: [] }), names)).toBe(
      "No matches — trying something else…",
    );
    expect(afterStepLabel(ok("get_menu", { restaurant_id: "R001" }, { dishes: [] }), names)).toBe(
      "Reading the menu at Chaat Hub 1…",
    );
    expect(afterStepLabel(ok("preview_order", {}, { total_rupees: 100, eta_min: 30 }), names)).toBe(
      "Writing up your order summary…",
    );
  });
  it("after a blocked step, says it is finding another way", () => {
    const peanut = err("add_to_cart", { dish_id: "D0010" }, "ALLERGEN_CONFLICT", "x");
    expect(afterStepLabel(peanut, names)).toBe("That didn't go through — finding another option…");
  });
});
