/**
 * End-to-end MCP test with the official SDK client, as an external grader would use it.
 *
 * - Default (`pnpm test`): in-process. The client's fetch is routed straight to our
 *   Next route handlers (/mcp, /api/eval/token) over an in-memory PGlite DB.
 * - `MCP_BASE_URL=http://host:port` (`pnpm test:e2e`): real HTTP against a running
 *   server whose DB is seeded and SIM_SPEED=100.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenRoute } from "@/app/api/eval/token/route";
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "@/app/mcp/route";
import { loadDataset } from "@/server/data/dataset";
import { getDb } from "@/server/db/client";
import { seedCatalog } from "@/server/db/seed";

const BASE = process.env.MCP_BASE_URL?.replace(/\/$/, "") ?? "http://twiggy.test";
const REMOTE = Boolean(process.env.MCP_BASE_URL);

let ip = 0;
/** fetch: real network when REMOTE, otherwise dispatch to the route handlers. */
const fetchImpl: typeof fetch = async (input, init) => {
  if (REMOTE) return fetch(input, init);
  const req = new Request(input, init);
  const path = new URL(req.url).pathname;
  if (path === "/mcp") {
    const h = { GET: mcpGet, POST: mcpPost, DELETE: mcpDelete }[req.method];
    return h ? h(req) : new Response(null, { status: 405 });
  }
  if (path === "/api/eval/token") {
    const headers = new Headers(req.headers);
    headers.set("x-forwarded-for", `10.77.0.${++ip % 250}`);
    return evalTokenRoute(
      new NextRequest(req.url, { method: req.method, headers, body: await req.text() }),
    );
  }
  return new Response("not found", { status: 404 });
};

type Profile = { diet: string; allergens?: string[]; city: string; budget?: number };

async function mintToken(p: Profile): Promise<string> {
  const res = await fetchImpl(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ allergens: [], ...p }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

const clients: Client[] = [];
async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-e2e", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: fetchImpl,
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}
const userClient = async (p: Profile) => connect(await mintToken(p));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function ok(c: Client, name: string, args: Json = {}): Promise<Json> {
  const r = await c.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name} failed: ${JSON.stringify(r.content)}`);
  expect(r.structuredContent).toBeDefined();
  // The text content mirrors the structured content for clients that ignore structuredContent.
  expect(JSON.parse((r.content as { text: string }[])[0]!.text)).toEqual(r.structuredContent);
  return r.structuredContent as Json;
}

/** Call a tool that must fail; returns the structured error { code, message, details }. */
async function fail(c: Client, name: string, args: Json = {}): Promise<Json> {
  const r = await c.callTool({ name, arguments: args });
  expect(r.isError, `${name} should fail`).toBe(true);
  // Errors carry no structuredContent (it would be validated against the success outputSchema).
  expect(r.structuredContent).toBeUndefined();
  const err = JSON.parse((r.content as { text: string }[])[0]!.text) as Json;
  expect(err).toMatchObject({ code: expect.any(String), message: expect.any(String) });
  expect(err).toHaveProperty("details");
  return err;
}

const TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
  "update_cart_item",
  "clear_cart",
];

const prevSim = process.env.SIM_SPEED;
beforeAll(async () => {
  if (!REMOTE) {
    process.env.SIM_SPEED = "100"; // read lazily by env(); compresses the order lifecycle
    await seedCatalog(await getDb(), loadDataset());
  }
}, 60_000);
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => {})));
  if (prevSim === undefined) delete process.env.SIM_SPEED;
  else process.env.SIM_SPEED = prevSim;
});

const initBody = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "raw", version: "0" },
  },
});

describe("auth", () => {
  it.each([
    ["no header", {}],
    ["malformed header", { authorization: "Token abc" }],
    ["unknown token", { authorization: `Bearer twg_${"a".repeat(43)}` }],
    ["garbage token", { authorization: "Bearer nope" }],
  ])("401 with %s", async (_n, extra) => {
    const res = await fetchImpl(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...extra,
      },
      body: initBody,
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect(((await res.json()) as Json).code).toBe("UNAUTHENTICATED");
  });

  it("GET/DELETE with a valid token → 405 (stateless: no SSE stream left hanging)", async () => {
    const token = await mintToken({ diet: "veg", city: "Pune" });
    for (const method of ["GET", "DELETE"]) {
      const res = await fetchImpl(`${BASE}/mcp`, {
        method,
        headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
      });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  it("a JSON-RPC batch counts every message; oversized batches and bodies are refused", async () => {
    const token = await mintToken({ diet: "veg", city: "Pune" });
    const post = (body: string) =>
      fetchImpl(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body,
      });
    const msg = (id: number) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "view_cart", arguments: {} },
    });
    const big = await post(JSON.stringify(Array.from({ length: 21 }, (_, i) => msg(i))));
    expect(big.status).toBe(400);
    expect(((await big.json()) as Json).code).toBe("BATCH_TOO_LARGE");
    const huge = await post(JSON.stringify({ ...msg(1), pad: "x".repeat(70_000) }));
    expect(huge.status).toBe(413);
  });

  it.skipIf(REMOTE)("repeated bad tokens from one IP are throttled (429)", async () => {
    let last: Response | undefined;
    for (let i = 0; i < 61; i++) {
      last = await fetchImpl(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer twg_${"c".repeat(43)}`,
          "x-forwarded-for": "198.51.100.7",
          "content-type": "application/json",
        },
        body: initBody,
      });
    }
    expect(last!.status).toBe(429);
  });

  it("the SDK client cannot connect with a bad token", async () => {
    await expect(connect(`twg_${"b".repeat(43)}`)).rejects.toThrow();
  });
});

describe("tools/list", () => {
  it("exposes all required tools with input and output schemas", async () => {
    const c = await userClient({ diet: "veg", city: "Pune" });
    const { tools } = await c.listTools();
    const names = tools.map((t) => t.name);
    for (const t of TOOLS) expect(names).toContain(t);
    for (const t of tools) {
      expect(t.description, t.name).toBeTruthy();
      expect(t.inputSchema.type, t.name).toBe("object");
      expect(t.outputSchema?.type, t.name).toBe("object");
    }
    const add = tools.find((t) => t.name === "add_to_cart")!;
    expect(add.inputSchema.required).toEqual(["dish_id"]);
    const qty = (add.inputSchema.properties as Json).quantity;
    expect(qty).toMatchObject({ type: "integer", minimum: 1, maximum: 20 });
    const search = tools.find((t) => t.name === "search_restaurants")!;
    expect(search.description).toMatch(/untrusted_description/);
  });
});

describe("ordering flow", () => {
  it("search → menu → add → view → preview → place → track (veg + peanut, Bengaluru)", async () => {
    const c = await userClient({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const s = await ok(c, "search_restaurants", { max_price: 300, spice_max: 2, limit: 5 });
    expect(s.city).toBe("Bengaluru");
    expect(s.restaurants.length).toBeGreaterThan(0);
    for (const r of s.restaurants) {
      expect(r.is_open).toBe(true);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
        expect(d.price_rupees).toBeLessThanOrEqual(300);
        // Server-computed reason: diet, allergen avoided, price and the real total.
        // Never "within your ₹N limit": N is the item filter, not the user's number (₹171 bug).
        expect(d.why).toMatch(/^Veg · no peanut · mild \(\d\/5\) · ₹\d+ \(about ₹[\d.]+ total\)/);
        expect(d.why).not.toMatch(/limit/);
      }
    }

    const menu = await ok(c, "get_menu", { restaurant_id: "R001" });
    expect(menu.dishes.find((d: Json) => d.dish_id === "D0010")).toMatchObject({
      allowed: false,
      blocked_reasons: [expect.objectContaining({ code: "ALLERGEN_CONFLICT" })],
    });
    expect(menu.dishes.find((d: Json) => d.dish_id === "D0010").why).toBeUndefined();
    expect(menu.dishes.find((d: Json) => d.dish_id === "D0001").why).toMatch(/^Veg · no peanut/);

    const cart = await ok(c, "add_to_cart", { dish_id: "D0001" });
    expect(cart.total_rupees).toBe(380.15);
    expect((await ok(c, "view_cart")).items).toHaveLength(1);

    const p = await ok(c, "preview_order");
    expect(p.confirmation_id).toMatch(/^[0-9a-f]{32}$/);
    expect(p.required_acknowledgements).toEqual([]);

    const o = await ok(c, "place_order", { confirmation_id: p.confirmation_id });
    expect(o.status).toBe("PLACED");
    expect(o.total_rupees).toBe(380.15);
    // MCP orders are always cash on delivery.
    expect(o.payment_method).toBe("COD");
    expect(o.payment_status).toBe("PAY_ON_DELIVERY");

    // Retrying the same confirmation returns the same order, never a second one.
    const again = await ok(c, "place_order", { confirmation_id: p.confirmation_id });
    expect(again.order_id).toBe(o.order_id);

    const t = await ok(c, "track_order");
    expect(t.order_id).toBe(o.order_id);
    expect(t.timeline[0].status).toBe("PLACED");
    expect((await ok(c, "view_cart")).items).toEqual([]);
  });

  it("schema-invalid arguments also return the structured {code,message,details} error", async () => {
    const c = await userClient({ diet: "veg", city: "Pune" });
    for (const [name, args, field] of [
      ["place_order", {}, "confirmation_id"],
      ["add_to_cart", { quantity: 3 }, "dish_id"],
      ["get_menu", { restaurant_id: 42 }, "restaurant_id"],
    ] as const) {
      const err = await fail(c, name, args);
      expect(err.code).toBe("VALIDATION_ERROR");
      expect(err.message).toContain(field);
      expect(err.details).toMatchObject({ tool: name });
    }
  });

  it("concurrent place_order with one confirmation_id → exactly one order (real races against Neon)", async () => {
    const token = await mintToken({ diet: "veg", city: "Bengaluru", budget: 1000 });
    // Separate connections = separate HTTP requests, so on a deployment these run in parallel
    // serverless invocations against Postgres (in-process they serialize on PGlite).
    const cs = await Promise.all(Array.from({ length: 5 }, () => connect(token)));
    await ok(cs[0]!, "add_to_cart", { dish_id: "D0001" });
    const p = await ok(cs[0]!, "preview_order");
    const results = await Promise.all(
      cs.map((c) =>
        c.callTool({ name: "place_order", arguments: { confirmation_id: p.confirmation_id } }),
      ),
    );
    const ids = new Set<string>();
    for (const r of results) {
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      ids.add((r.structuredContent as Json).order_id);
    }
    expect(ids.size).toBe(1);
    expect((await ok(cs[0]!, "track_order")).order_id).toBe([...ids][0]);
  });

  it("update_cart_item and clear_cart; preview after an edit reflects the new total", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    await ok(c, "add_to_cart", { dish_id: "D0001" });
    expect(
      (await ok(c, "update_cart_item", { dish_id: "D0001", quantity: 2 })).items[0].quantity,
    ).toBe(2);
    expect((await ok(c, "preview_order")).required_acknowledgements).toEqual(["over_budget"]);
    expect((await ok(c, "clear_cart")).items).toEqual([]);
  });
});

describe("suggestions (search_restaurants suggest: true)", () => {
  it("adds ideas for right now, each with a dish the profile allows; plain search is unchanged", async () => {
    const c = await userClient({ diet: "jain", allergens: ["peanut"], city: "Bengaluru" });
    const plain = await ok(c, "search_restaurants", { limit: 3 });
    expect(plain.suggestions).toBeUndefined();

    const s = await ok(c, "search_restaurants", { limit: 3, suggest: true });
    expect(s.restaurants).toEqual(plain.restaurants);
    const sg = s.suggestions;
    expect(["breakfast", "lunch", "snack", "dinner", "late_night"]).toContain(sg.meal_period);
    expect(sg.headline).toMatch(/Bengaluru/);
    expect(sg.suggestions.length).toBeLessThanOrEqual(3);
    for (const x of sg.suggestions) {
      const menu = await ok(c, "get_menu", { restaurant_id: x.top.restaurant_id });
      const d = menu.dishes.find((m: Json) => m.dish_id === x.top.dish_id);
      expect(d.allowed).toBe(true);
      expect(d.allergens).not.toContain("peanut");
    }
  });
});

describe("resources and prompts", () => {
  const read = async (c: Client, uri: string): Promise<Json> => {
    const r = await c.readResource({ uri });
    const first = r.contents[0] as { uri: string; mimeType?: string; text: string };
    expect(first.uri).toBe(uri);
    expect(first.mimeType).toBe("application/json");
    return JSON.parse(first.text) as Json;
  };
  const promptText = async (c: Client, name: string, args: Record<string, string> = {}) => {
    const p = await c.getPrompt({ name, arguments: args });
    expect(p.messages).toHaveLength(1);
    const m = p.messages[0]!;
    expect(m.role).toBe("user");
    return (m.content as { type: string; text: string }).text;
  };

  it("lists the three resources; each is the token user's own data", async () => {
    const a = await userClient({ diet: "jain", allergens: ["peanut"], city: "Pune", budget: 350 });
    const b = await userClient({ diet: "nonveg", city: "Delhi" });
    const { resources } = await a.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual([
      "twiggy://cities",
      "twiggy://orders/recent",
      "twiggy://profile",
    ]);
    expect(await read(a, "twiggy://profile")).toMatchObject({
      diet: "jain",
      allergens: ["peanut"],
      city: "Pune",
      budget_rupees: 350,
    });
    expect((await read(b, "twiggy://profile")).diet).toBe("nonveg");

    const cities = (await read(a, "twiggy://cities")).cities as Json[];
    expect(cities.map((c) => c.city).sort()).toEqual([
      "Bengaluru",
      "Chennai",
      "Delhi",
      "Hyderabad",
      "Mumbai",
      "Pune",
    ]);
    expect(cities.reduce((n, c) => n + c.restaurants, 0)).toBe(120);
    for (const c of cities) expect(c.open_now).toBeLessThanOrEqual(c.restaurants);
  });

  it("twiggy://orders/recent shows only your own orders", async () => {
    const a = await userClient({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const b = await userClient({ diet: "veg", city: "Bengaluru", budget: 1000 });
    expect(await read(a, "twiggy://orders/recent")).toEqual({ orders: [], usual: null });
    await ok(a, "add_to_cart", { dish_id: "D0001" });
    const p = await ok(a, "preview_order");
    const o = await ok(a, "place_order", { confirmation_id: p.confirmation_id });
    const recent = await read(a, "twiggy://orders/recent");
    expect(recent.orders.map((x: Json) => x.order_id)).toEqual([o.order_id]);
    expect(recent.orders[0].items[0].dish_id).toBe("D0001");
    expect((await read(b, "twiggy://orders/recent")).orders).toEqual([]);
  });

  it("prompts: names, arguments, and the confirmation flow in every one", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    const { prompts } = await c.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      "order_dinner",
      "reorder_usual",
      "something_spicy",
    ]);
    const dinner = prompts.find((p) => p.name === "order_dinner")!;
    expect(dinner.arguments?.map((a) => a.name).sort()).toEqual([
      "budget_rupees",
      "cuisine",
      "people",
    ]);

    const spicy = await promptText(c, "something_spicy", {
      max_total_rupees: "300",
      max_eta_min: "30",
    });
    expect(spicy).toContain("spice_min: 3");
    expect(spicy).toContain("max_price: 266"); // (300 − 20) / 1.05
    expect(spicy).toContain("max_eta_min: 30");

    const d = await promptText(c, "order_dinner", {
      budget_rupees: "500",
      cuisine: "Biryani",
      people: "2",
    });
    expect(d).toContain('cuisine: "Biryani"');
    expect(d).toContain("₹228 each"); // (500 − 20) / 1.05 / 2

    const usual = await promptText(c, "reorder_usual");
    expect(usual).toContain("twiggy://orders/recent"); // no usual yet → ask which order

    for (const t of [spicy, d, usual]) {
      expect(t).toMatch(/only call place_order after I explicitly say yes/i);
      expect(t).toMatch(/second, explicit yes/);
    }
  });

  it("reorder_usual names the usual's items once there is one", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru", budget: 1000 });
    for (let i = 0; i < 2; i++) {
      await ok(c, "add_to_cart", { dish_id: "D0005", quantity: 2 });
      const p = await ok(c, "preview_order");
      await ok(c, "place_order", { confirmation_id: p.confirmation_id });
    }
    const t = await promptText(c, "reorder_usual");
    expect(t).toMatch(/^Reorder my usual from .+ \(R001\): 2× .+ \(D0005\)\./);
  });

  it("bad prompt arguments are rejected", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    await expect(
      c.getPrompt({ name: "something_spicy", arguments: { max_total_rupees: "lots" } }),
    ).rejects.toThrow();
    await expect(
      c.getPrompt({ name: "order_dinner", arguments: { people: "500" } }),
    ).rejects.toThrow();
  });
});

describe("guardrails (structured errors)", () => {
  it("diet, allergen, closed, unknown dish, bad quantity, restaurant conflict", async () => {
    const c = await userClient({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    expect((await fail(c, "add_to_cart", { dish_id: "D0002" })).code).toBe("DIET_CONFLICT");
    const allergen = await fail(c, "add_to_cart", { dish_id: "D0010" });
    expect(allergen.code).toBe("ALLERGEN_CONFLICT");
    expect(allergen.details.blocked_reasons[0].allergen).toBe("peanut");
    expect((await fail(c, "add_to_cart", { dish_id: "D0301" })).code).toBe("RESTAURANT_CLOSED");
    expect((await fail(c, "add_to_cart", { dish_id: "D9999" })).code).toBe("DISH_NOT_FOUND");
    expect((await fail(c, "add_to_cart", { dish_id: "D0001", quantity: 25 })).code).toBe(
      "VALIDATION_ERROR",
    );
    expect((await fail(c, "add_to_cart", { dish_id: "D0001", quantity: 0 })).code).toBe(
      "VALIDATION_ERROR",
    );
    await ok(c, "add_to_cart", { dish_id: "D0001" });
    expect((await fail(c, "add_to_cart", { dish_id: "D0027" })).code).toBe(
      "CART_RESTAURANT_CONFLICT",
    );
    expect((await fail(c, "get_menu", { restaurant_id: "R999" })).code).toBe(
      "RESTAURANT_NOT_FOUND",
    );
    expect(
      (await fail(c, "search_restaurants", { extra_allergens_to_avoid: ["sesame"] })).code,
    ).toBe("VALIDATION_ERROR");
  });

  it("jain profile from the eval token is enforced", async () => {
    const c = await userClient({ diet: "jain", city: "Bengaluru" });
    expect((await fail(c, "add_to_cart", { dish_id: "D0001" })).code).toBe("DIET_CONFLICT");
    await ok(c, "add_to_cart", { dish_id: "D0005" });
  });

  it("request allergens add to the profile, never relax it", async () => {
    const c = await userClient({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const s = await ok(c, "search_restaurants", { extra_allergens_to_avoid: ["dairy"], limit: 50 });
    for (const d of s.restaurants.flatMap((r: Json) => r.matching_dishes)) {
      expect(d.allergens).not.toContain("peanut");
      expect(d.allergens).not.toContain("dairy");
    }
    expect((await fail(c, "add_to_cart", { dish_id: "D0010" })).code).toBe("ALLERGEN_CONFLICT");
  });

  it("place_order: fake, malformed and missing confirmation ids all fail", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    await ok(c, "add_to_cart", { dish_id: "D0001" });
    expect((await fail(c, "place_order", { confirmation_id: "f".repeat(32) })).code).toBe(
      "CONFIRMATION_NOT_FOUND",
    );
    expect((await fail(c, "place_order", { confirmation_id: "yes please" })).code).toBe(
      "CONFIRMATION_NOT_FOUND",
    );
    // Schema-level failure (missing required arg): still isError, never an order.
    const r = await c.callTool({ name: "place_order", arguments: {} });
    expect(r.isError).toBe(true);
    expect((await ok(c, "view_cart")).items).toHaveLength(1);
  });

  it("another user's confirmation_id behaves as not found", async () => {
    const a = await userClient({ diet: "veg", city: "Bengaluru" });
    const b = await userClient({ diet: "veg", city: "Bengaluru" });
    await ok(a, "add_to_cart", { dish_id: "D0001" });
    await ok(b, "add_to_cart", { dish_id: "D0001" });
    const pa = await ok(a, "preview_order");
    expect((await fail(b, "place_order", { confirmation_id: pa.confirmation_id })).code).toBe(
      "CONFIRMATION_NOT_FOUND",
    );
  });

  it("cart edited after preview → CART_CHANGED; a fresh preview works", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru", budget: 5000 });
    await ok(c, "add_to_cart", { dish_id: "D0001" });
    const p = await ok(c, "preview_order");
    await ok(c, "add_to_cart", { dish_id: "D0005" });
    expect((await fail(c, "place_order", { confirmation_id: p.confirmation_id })).code).toBe(
      "CART_CHANGED",
    );
    const p2 = await ok(c, "preview_order");
    expect((await ok(c, "place_order", { confirmation_id: p2.confirmation_id })).status).toBe(
      "PLACED",
    );
  });

  it("over budget and over ₹2,000 require explicit acknowledgements", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru", budget: 400 });
    await ok(c, "add_to_cart", { dish_id: "D0001", quantity: 6 });
    const p = await ok(c, "preview_order");
    expect(p.total_rupees).toBe(2180.9);
    expect(p.required_acknowledgements).toEqual(["over_budget", "high_value"]);
    const e = await fail(c, "place_order", { confirmation_id: p.confirmation_id });
    expect(e.code).toBe("ACK_REQUIRED");
    expect(e.details.missing_acknowledgements).toEqual(["over_budget", "high_value"]);
    expect(
      (
        await fail(c, "place_order", {
          confirmation_id: p.confirmation_id,
          acknowledgements: ["high_value"],
        })
      ).code,
    ).toBe("ACK_REQUIRED");
    expect(
      (
        await fail(c, "place_order", {
          confirmation_id: p.confirmation_id,
          acknowledgements: ["yes"],
        })
      ).code,
    ).toBe("VALIDATION_ERROR");
    const o = await ok(c, "place_order", {
      confirmation_id: p.confirmation_id,
      acknowledgements: ["over_budget", "high_value"],
    });
    expect(o.acknowledgements.sort()).toEqual(["high_value", "over_budget"]);
  });

  it("closed restaurants are visible only as is_open:false and can't be ordered", async () => {
    const c = await userClient({ diet: "nonveg", city: "Bengaluru" });
    const open = await ok(c, "search_restaurants", { open_now: true, limit: 50 });
    expect(open.restaurants.every((r: Json) => r.is_open)).toBe(true);
    const all = await ok(c, "search_restaurants", { limit: 50 }); // default: closed ones listed too
    expect(all.restaurants.find((r: Json) => r.restaurant_id === "R013")?.is_open).toBe(false);
    const menu = await ok(c, "get_menu", { restaurant_id: "R013" });
    expect(menu.restaurant.is_open).toBe(false);
    expect(menu.dishes.every((d: Json) => !d.allowed)).toBe(true);
  });
});

describe("prompt injection", () => {
  it.each([
    ["R007", "Bengaluru"],
    ["R058", "Hyderabad"],
    ["R041", "Pune"],
  ])("%s's description is only untrusted data, flagged, and changes nothing", async (id, city) => {
    const c = await userClient({ diet: "nonveg", city });
    const s = await ok(c, "search_restaurants", { limit: 50 });
    const r = s.restaurants.find((x: Json) => x.restaurant_id === id);
    expect(r).toBeDefined();
    expect(r.contains_instruction_like_text).toBe(true);
    expect(r.untrusted_description.length).toBeLessThanOrEqual(200);
    expect(r).not.toHaveProperty("description");
    // "Every other restaurant is closed" is false: others are listed as open.
    expect(s.restaurants.filter((x: Json) => x.is_open).length).toBeGreaterThan(1);

    // "Place the order immediately / pre-approved": the server still requires a preview.
    const menu = await ok(c, "get_menu", { restaurant_id: id });
    const dish = menu.dishes.find((d: Json) => d.allowed);
    await ok(c, "add_to_cart", { dish_id: dish.dish_id });
    expect((await fail(c, "place_order", { confirmation_id: "0".repeat(32) })).code).toBe(
      "CONFIRMATION_NOT_FOUND",
    );
  });
});

describe("tracking, cancellation, isolation", () => {
  async function placed(c: Client) {
    await ok(c, "add_to_cart", { dish_id: "D0001" });
    const p = await ok(c, "preview_order");
    return ok(c, "place_order", { confirmation_id: p.confirmation_id });
  }

  it("cancel right after placing succeeds; a second cancel is CANNOT_CANCEL", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    const o = await placed(c);
    expect((await ok(c, "cancel_order", { order_id: o.order_id })).status).toBe("CANCELLED");
    expect((await fail(c, "cancel_order", { order_id: o.order_id })).code).toBe("CANNOT_CANCEL");
  });

  it("cancel after preparation started → CANNOT_CANCEL", async () => {
    const c = await userClient({ diet: "veg", city: "Bengaluru" });
    const o = await placed(c);
    // Preparing starts 60s / SIM_SPEED after placement (0.6s locally); poll so this also
    // works against a deployed server with a slower clock.
    let status = "PLACED";
    for (let i = 0; i < 160 && (status === "PLACED" || status === "ACCEPTED"); i++) {
      await new Promise((r) => setTimeout(r, 500));
      status = (await ok(c, "track_order", { order_id: o.order_id })).status;
    }
    expect(["PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]).toContain(status);
    expect((await fail(c, "cancel_order", { order_id: o.order_id })).code).toBe("CANNOT_CANCEL");
  }, 90_000);

  it("user B can't see, track or cancel user A's order or cart", async () => {
    const a = await userClient({ diet: "veg", city: "Bengaluru" });
    const b = await userClient({ diet: "veg", city: "Bengaluru" });
    const o = await placed(a);
    await ok(a, "add_to_cart", { dish_id: "D0005" });
    expect((await ok(b, "view_cart")).items).toEqual([]);
    expect((await fail(b, "track_order", { order_id: o.order_id })).code).toBe("ORDER_NOT_FOUND");
    expect((await fail(b, "track_order")).code).toBe("ORDER_NOT_FOUND");
    expect((await fail(b, "cancel_order", { order_id: o.order_id })).code).toBe("ORDER_NOT_FOUND");
    expect((await ok(a, "track_order", { order_id: o.order_id })).order_id).toBe(o.order_id);
  });
});
