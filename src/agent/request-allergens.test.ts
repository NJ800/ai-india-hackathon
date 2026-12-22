import type { ToolSet, UIMessage } from "ai";
import { describe, expect, it, vi } from "vitest";
import { withRequestAllergens } from "./request-allergens";

const mcp = (data: unknown) => ({
  structuredContent: data,
  content: [{ type: "text", text: JSON.stringify(data) }],
});
const errCode = (r: unknown) =>
  JSON.parse((r as { content: { text: string }[] }).content[0]!.text).code as string;
const isErr = (r: unknown) => (r as { isError?: boolean }).isError === true;

const user = (text: string): UIMessage => ({
  id: Math.random().toString(36),
  role: "user",
  parts: [{ type: "text", text }],
});

const PEANUT_DISH = { dish_id: "D0010", name: "Lemon Rice", allergens: ["peanut"] };
const SAFE_DISH = { dish_id: "D0001", name: "Mysore Masala Dosa", allergens: ["gluten"] };

function fakeTools(cartItems: unknown[] = []) {
  const calls: { tool: string; input: Record<string, unknown> }[] = [];
  const tool = (name: string, result: unknown) => ({
    inputSchema: {},
    execute: vi.fn(async (input: Record<string, unknown>) => {
      calls.push({ tool: name, input });
      return result;
    }),
  });
  const tools = {
    search_restaurants: tool(
      "search_restaurants",
      mcp({ restaurants: [{ restaurant_id: "R001", matching_dishes: [SAFE_DISH] }] }),
    ),
    get_menu: tool("get_menu", mcp({ dishes: [PEANUT_DISH, SAFE_DISH] })),
    add_to_cart: tool("add_to_cart", mcp({ item_count: 1 })),
    view_cart: tool("view_cart", mcp({ items: cartItems })),
    preview_order: tool("preview_order", mcp({ confirmation_id: "x" })),
  } as unknown as ToolSet;
  return { tools, calls };
}

const run = (tools: ToolSet, name: string, input: Record<string, unknown>) =>
  (tools[name]!.execute as (i: unknown, o: unknown) => Promise<unknown>)(input, {
    toolCallId: "t",
    messages: [],
  });

describe("withRequestAllergens", () => {
  it("changes nothing when the user named no one-off allergen", () => {
    const { tools } = fakeTools();
    expect(withRequestAllergens(tools, [user("kuch teekha dikhao")])).toBe(tools);
  });

  it("adds the restriction to every search and menu call", async () => {
    const { tools, calls } = fakeTools();
    const t = withRequestAllergens(tools, [user("mungfali allergy hai")]);
    await run(t, "search_restaurants", { spice_min: 3 });
    await run(t, "get_menu", { restaurant_id: "R001", extra_allergens_to_avoid: ["soy"] });
    expect(calls[0]!.input.extra_allergens_to_avoid).toEqual(["peanut"]);
    expect(calls[1]!.input.extra_allergens_to_avoid).toEqual(["soy", "peanut"]);
  });

  it("refuses to add a dish that contains it, without calling the server", async () => {
    const { tools, calls } = fakeTools();
    const t = withRequestAllergens(tools, [user("no peanuts today")]);
    await run(t, "get_menu", { restaurant_id: "R001" });
    const r = await run(t, "add_to_cart", { dish_id: "d0010" });
    expect(isErr(r)).toBe(true);
    expect(errCode(r)).toBe("ALLERGEN_CONFLICT");
    expect(calls.some((c) => c.tool === "add_to_cart")).toBe(false);
  });

  it("fails closed for a dish whose allergens it hasn't seen", async () => {
    const { tools, calls } = fakeTools();
    const t = withRequestAllergens(tools, [user("bina mungfali")]);
    const r = await run(t, "add_to_cart", { dish_id: "D0999" });
    expect(errCode(r)).toBe("ALLERGEN_UNVERIFIED");
    expect(calls.some((c) => c.tool === "add_to_cart")).toBe(false);
  });

  it("adds a safe dish it has seen (earlier turn or this turn)", async () => {
    const { tools, calls } = fakeTools();
    const t = withRequestAllergens(tools, [user("mungfali allergy hai")]);
    await run(t, "search_restaurants", {});
    const r = await run(t, "add_to_cart", { dish_id: "D0001" });
    expect(isErr(r)).toBe(false);
    expect(calls.at(-1)!.tool).toBe("add_to_cart");
  });

  it("blocks the preview when the cart already holds a dish with it (added before it was said)", async () => {
    const { tools, calls } = fakeTools([PEANUT_DISH]);
    const t = withRequestAllergens(tools, [
      user("add lemon rice"),
      user("wait, mungfali allergy hai"),
    ]);
    const r = await run(t, "preview_order", {});
    expect(errCode(r)).toBe("ALLERGEN_CONFLICT");
    expect(calls.some((c) => c.tool === "preview_order")).toBe(false);
  });

  it("blocks the preview when a cart item's allergens are unknown", async () => {
    const { tools } = fakeTools([{ dish_id: "D0002", name: "Mystery", allergens: null }]);
    const t = withRequestAllergens(tools, [user("no dairy")]);
    expect(errCode(await run(t, "preview_order", {}))).toBe("ALLERGEN_UNVERIFIED");
  });

  it("lets a clean cart preview", async () => {
    const { tools, calls } = fakeTools([SAFE_DISH]);
    const t = withRequestAllergens(tools, [user("no dairy")]);
    expect(isErr(await run(t, "preview_order", {}))).toBe(false);
    expect(calls.at(-1)!.tool).toBe("preview_order");
  });
});
