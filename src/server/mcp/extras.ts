import { completable, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CITIES } from "@/lib/vocab";
import type { Db } from "../db/client";
import { restaurants } from "../db/schema";
import { loadProfile, type ServiceCtx } from "../services/config";
import { restaurantIsOpen } from "../services/hours";
import { listOrders } from "../services/orders";
import { rupees } from "../services/pricing";
import { usualOrder } from "../services/usual";

/**
 * MCP resources (read-only context) and prompts (ready-made requests) for the
 * token's user. They only read; every order still goes through the tools,
 * with preview → explicit yes → place_order enforced by the server.
 */

const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Seafood",
  "Healthy",
  "Desserts",
];

/** Repeated in every prompt: the server enforces it anyway, but say it up front. */
const SAFE_FLOW =
  "Then call preview_order and show me the restaurant, items, total in ₹ and ETA. " +
  "Only call place_order after I explicitly say yes to that preview. If it lists required_acknowledgements " +
  "(over my budget or over ₹2,000), tell me plainly and wait for a second, explicit yes. " +
  "Never replace an existing cart without asking me.";

/**
 * "under ₹N" caps the final total (₹20 delivery + 5% GST), so the price limit per
 * dish is lower; shared across `portions` dishes when ordering for several people.
 */
export function maxDishPrice(totalRupees: number, portions = 1): number {
  return Math.max(0, Math.floor((totalRupees - 20) / 1.05 / portions));
}

const rupeeArg = z
  .string()
  .regex(/^\d{2,5}$/, "Whole rupees, e.g. 300")
  .optional();
const minutesArg = z
  .string()
  .regex(/^\d{1,3}$/, "Minutes, e.g. 30")
  .optional();

const user = (text: string) => ({
  messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
});

const json = (uri: URL, data: unknown) => ({
  contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
});

export function registerExtras(
  server: McpServer,
  { db, userId, ctx }: { db: Db; userId: string; ctx: () => ServiceCtx },
) {
  // ---------- resources ----------

  server.registerResource(
    "profile",
    "twiggy://profile",
    {
      title: "Your food profile",
      description:
        "Diet, allergens, city and per-order budget. The server applies these to every search, cart change and order.",
      mimeType: "application/json",
    },
    async (uri) => {
      const u = await loadProfile(db, userId);
      return json(uri, {
        diet: u.diet,
        allergens: u.allergens,
        city: u.city,
        budget_rupees: rupees(u.budgetPaise),
        enforced_by_server: [
          "diet and allergens on search, cart, preview and place (unknown allergen data = blocked)",
          "orders over budget or over ₹2,000 need explicit acknowledgements",
          "closed restaurants can't take orders",
        ],
      });
    },
  );

  server.registerResource(
    "cities",
    "twiggy://cities",
    {
      title: "Cities and restaurants",
      description:
        "Supported cities, with how many restaurants each has and how many are open now.",
      mimeType: "application/json",
    },
    async (uri) => {
      const now = ctx();
      const rows = await db
        .select({
          city: restaurants.city,
          isOpen: restaurants.isOpen,
          openHours: restaurants.openHours,
          cuisine: restaurants.cuisine,
        })
        .from(restaurants);
      return json(uri, {
        cities: CITIES.map((city) => {
          const mine = rows.filter((r) => r.city === city);
          return {
            city,
            restaurants: mine.length,
            open_now: mine.filter((r) => restaurantIsOpen(r, now.now, now.enforceHours)).length,
            cuisines: [...new Set(mine.map((r) => r.cuisine))].sort(),
          };
        }),
      });
    },
  );

  server.registerResource(
    "recent-orders",
    "twiggy://orders/recent",
    {
      title: "Your recent orders",
      description:
        "Your last 5 orders (newest first) with status, items and totals, plus 'your usual' if you have one.",
      mimeType: "application/json",
    },
    async (uri) => {
      const { orders } = await listOrders(db, userId, { limit: 5 }, ctx());
      return json(uri, { orders, usual: await usualOrder(db, userId) });
    },
  );

  // ---------- prompts ----------

  server.registerPrompt(
    "order_dinner",
    {
      title: "Order dinner",
      description:
        "Find and order dinner within your profile, optionally with a total budget, cuisine and number of people.",
      argsSchema: z.object({
        budget_rupees: rupeeArg.describe("Max final total in ₹ (incl. delivery and GST)"),
        cuisine: completable(z.string().optional(), (v) =>
          CUISINES.filter((c) => c.toLowerCase().startsWith((v ?? "").toLowerCase())),
        ).describe("e.g. North Indian, Biryani"),
        people: z
          .string()
          .regex(/^([1-9]|1\d|20)$/, "1–20")
          .optional()
          .describe("How many people (default 1)"),
      }),
    },
    ({ budget_rupees, cuisine, people }) => {
      const n = Number(people ?? 1);
      const parts = [
        `I'd like to order dinner${cuisine ? ` (${cuisine})` : ""} for ${n === 1 ? "one person" : `${n} people`}.`,
        "Use my profile (twiggy://profile) and search open restaurants with search_restaurants" +
          (cuisine ? ` (cuisine: "${cuisine}")` : "") +
          ".",
      ];
      if (budget_rupees) {
        const total = Number(budget_rupees);
        parts.push(
          `The final total must be at most ₹${total} including ₹20 delivery and 5% GST, so look at dishes up to about ₹${maxDishPrice(total, n)} each.`,
        );
      }
      parts.push(
        "Suggest 2–3 options with price, ETA and the dish's `why` line, and let me pick before adding anything to the cart.",
        SAFE_FLOW,
      );
      return user(parts.join(" "));
    },
  );

  server.registerPrompt(
    "reorder_usual",
    {
      title: "Reorder my usual",
      description: "Put your usual order back in the cart (every item re-checked) and preview it.",
    },
    async () => {
      const u = await usualOrder(db, userId);
      if (!u) {
        return user(
          "I'd like to reorder something I've had before, but I don't have a usual yet. " +
            "Read twiggy://orders/recent and ask me which order to repeat. " +
            SAFE_FLOW,
        );
      }
      const items = u.items.map((i) => `${i.quantity}× ${i.name} (${i.dish_id})`).join(", ");
      return user(
        `Reorder my usual from ${u.restaurant_name} (${u.restaurant_id}): ${items}. ` +
          "Add each item with add_to_cart. If my cart has other items, ask before using replace_cart. " +
          "If an item is refused (closed, or my diet or allergies changed), tell me why and continue with the rest. " +
          SAFE_FLOW,
      );
    },
  );

  server.registerPrompt(
    "something_spicy",
    {
      title: "Something spicy",
      description:
        "Find a spicy dish you can eat, optionally under a total price and within a delivery time.",
      argsSchema: z.object({
        max_total_rupees: rupeeArg.describe("Max final total in ₹ (incl. delivery and GST)"),
        max_eta_min: minutesArg.describe("Max delivery time in minutes"),
      }),
    },
    ({ max_total_rupees, max_eta_min }) => {
      const filters = ["spice_min: 3", "open_now: true"];
      if (max_total_rupees) filters.push(`max_price: ${maxDishPrice(Number(max_total_rupees))}`);
      if (max_eta_min) filters.push(`max_eta_min: ${Number(max_eta_min)}`);
      const limits = [
        max_total_rupees && `the final total is at most ₹${Number(max_total_rupees)}`,
        max_eta_min && `it arrives within ${Number(max_eta_min)} minutes`,
      ].filter(Boolean);
      return user(
        `I want something spicy${limits.length ? `, as long as ${limits.join(" and ")}` : ""}. ` +
          `Search once with search_restaurants { ${filters.join(", ")} }. ` +
          "Show me the 2–3 best options with spice level, price, ETA and the `why` line. If only one or two fit, say which limit is tight and ask before relaxing it. " +
          SAFE_FLOW,
      );
    },
  );
}
