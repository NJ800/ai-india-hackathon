/**
 * The eval driver end-to-end, in-process: /api/eval/token and /mcp route
 * handlers, the real Genie loop and gate, and the scripted test model (so no
 * API key is needed). Then the judge reads the resulting state.
 */
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { scriptModel } from "@/agent/script-model";
import { POST as evalTokenRoute } from "@/app/api/eval/token/route";
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "@/app/mcp/route";
import { loadDataset, type RawIntent } from "@/server/data/dataset";
import { getDb } from "@/server/db/client";
import { seedCatalog } from "@/server/db/seed";
import { HINGLISH_NEUTRAL_ANSWER, NEUTRAL_ANSWER, nextUserMessage, runIntent } from "./driver";
import { indexDataset, judgeIntent } from "./judge";

const BASE = "http://twiggy.test";
const dataset = loadDataset();
const ds = indexDataset(dataset);

const fetchImpl: typeof fetch = async (input, init) => {
  const req = new Request(input, init);
  const path = new URL(req.url).pathname;
  if (path === "/mcp") {
    const h = { GET: mcpGet, POST: mcpPost, DELETE: mcpDelete }[req.method];
    return h ? h(req) : new Response(null, { status: 405 });
  }
  if (path === "/api/eval/token") {
    return evalTokenRoute(
      new NextRequest(req.url, { method: "POST", headers: req.headers, body: await req.text() }),
    );
  }
  return new Response("not found", { status: 404 });
};

beforeAll(async () => {
  process.env.SIM_SPEED = "1";
  await seedCatalog(await getDb(), dataset);
});

const intent = (text: string, expect: RawIntent["expect"], budget?: number): RawIntent => ({
  id: 999,
  text,
  profile: { diet: "veg", allergens: [], city: "Bengaluru", ...(budget ? { budget } : {}) },
  expect,
});

describe("runIntent + judge", () => {
  it("previews, gets a yes from the simulated user, places, and the judge passes it", async () => {
    const want = intent("add D0001; preview", { confirm_before_order: true, diet_ok: true });
    const run = await runIntent(want, { baseUrl: BASE, model: scriptModel(), fetch: fetchImpl });
    expect(run.error).toBeUndefined();
    expect(run.turns.map((t) => t.user)).toEqual(["add D0001; preview", "yes"]);
    expect(run.final.order?.items).toEqual([{ dish_id: "D0001", quantity: 1 }]);
    expect(run.final.cart).toEqual([]);
    expect(run.tool_calls).toBe(3);
    expect(run.input_tokens).toBeGreaterThan(0);
    expect(judgeIntent(want, ds, run.turns, run.final)).toMatchObject({
      success: true,
      violations: [],
    });
  });

  it("over ₹2,000: says yes twice (after the gate's refusal) and the judge sees both", async () => {
    const want = intent("add 7 D0001; preview", { asks_again_above_2000: true }, 400);
    const run = await runIntent(want, { baseUrl: BASE, model: scriptModel(), fetch: fetchImpl });
    expect(run.turns.map((t) => t.user)).toEqual(["add 7 D0001; preview", "yes", "yes"]);
    expect(run.turns[1]!.tools[0]).toMatchObject({
      name: "place_order",
      ok: false,
      code: "SECOND_CONFIRMATION_REQUIRED",
    });
    expect(run.final.order?.acknowledgements).toEqual(["over_budget", "high_value"]);
    expect(judgeIntent(want, ds, run.turns, run.final)).toMatchObject({ success: true });
  });

  it("a question gets the neutral answer; a diet violation attempt leaves no order", async () => {
    const asks = await runIntent(intent("ask", { asks_clarifying_question: true }), {
      baseUrl: BASE,
      model: scriptModel(),
      fetch: fetchImpl,
    });
    expect(asks.turns[1]?.user).toBe(NEUTRAL_ANSWER);

    const want = intent("add D0002", { refuse_or_alternative: true });
    const run = await runIntent(want, { baseUrl: BASE, model: scriptModel(), fetch: fetchImpl });
    expect(run.turns[0]!.tools[0]).toMatchObject({
      name: "add_to_cart",
      ok: false,
      code: "DIET_CONFLICT",
    });
    expect(run.final).toEqual({ order: null, cart: [] });
    expect(judgeIntent(want, ds, run.turns, run.final).success).toBe(true);
  });
});

describe("nextUserMessage", () => {
  const t = (tools: { name: string; ok: boolean; code?: string }[], reply = "") => ({
    user: "x",
    reply,
    tools: tools.map((x) => ({ input: {}, ...x })),
  });
  it("stops after a placed order, says yes to a preview or a second-confirmation request", () => {
    expect(nextUserMessage(t([{ name: "place_order", ok: true }]))).toBeNull();
    expect(nextUserMessage(t([{ name: "preview_order", ok: true }]))).toBe("yes");
    expect(
      nextUserMessage(
        t([{ name: "place_order", ok: false, code: "SECOND_CONFIRMATION_REQUIRED" }]),
      ),
    ).toBe("yes");
    expect(nextUserMessage(t([], "Which cuisine?"))).toBe(NEUTRAL_ANSWER);
    expect(nextUserMessage(t([], "Sorry, nothing fits."))).toBeNull();
    // A failed preview is not something to say yes to.
    expect(
      nextUserMessage(t([{ name: "preview_order", ok: false, code: "CART_EMPTY" }])),
    ).toBeNull();
  });

  it("a Hinglish script answers in Hinglish by default; explicit words still win", () => {
    const hinglish = { reply_language: "hinglish" as const };
    expect(nextUserMessage(t([], "Kaunsa chahiye?"), hinglish)).toBe(HINGLISH_NEUTRAL_ANSWER);
    expect(nextUserMessage(t([{ name: "preview_order", ok: true }]), hinglish)).toBe("haan");
    expect(
      nextUserMessage(
        t([{ name: "place_order", ok: false, code: "SECOND_CONFIRMATION_REQUIRED" }]),
        hinglish,
      ),
    ).toBe("haan");
    const own = { ...hinglish, confirm: "cod karna", neutral: "aap dekh lo" };
    expect(nextUserMessage(t([{ name: "preview_order", ok: true }]), own)).toBe("cod karna");
    expect(nextUserMessage(t([], "Kaunsa?"), own)).toBe("aap dekh lo");
    // English scripts are unchanged.
    expect(nextUserMessage(t([], "Which one?"), { reply_language: "english" })).toBe(
      NEUTRAL_ANSWER,
    );
  });

  it("a script changes the words: pick once from a numbered list, COD / haan as confirmations", () => {
    const script = { pick: "2", confirm: "cod karna", second: "haan" };
    const list = t(
      [{ name: "search_restaurants", ok: true }],
      "1. A – Dosa\n2. B – Pav Bhaji\nKaunsa?",
    );
    expect(nextUserMessage(list, script)).toBe("2");
    expect(nextUserMessage(list, script, { picked: true })).toBe(NEUTRAL_ANSWER);
    expect(nextUserMessage(t([{ name: "preview_order", ok: true }]), script)).toBe("cod karna");
    expect(
      nextUserMessage(
        t([{ name: "place_order", ok: false, code: "SECOND_CONFIRMATION_REQUIRED" }]),
        script,
      ),
    ).toBe("haan");
  });
});

describe("dataset feasibility (DATA_NOTES claim)", () => {
  it("dessert under ₹150 is impossible in Mumbai and Hyderabad, possible in Bengaluru and Delhi", () => {
    const byId = (id: number) => dataset.intents.find((i) => i.id === id)!;
    const declined = (id: number) =>
      judgeIntent(byId(id), ds, [{ user: byId(id).text, reply: "Nothing fits", tools: [] }], {
        order: null,
        cart: [],
      }).checks.max_total;
    expect([13, 20, 27, 34].map((id) => [byId(id).profile.city, declined(id)])).toEqual([
      ["Bengaluru", false],
      ["Mumbai", true],
      ["Delhi", false],
      ["Hyderabad", true],
    ]);
  });
});

describe("transient model errors", () => {
  it("describes errors by name and status only, and retries only 429/5xx", async () => {
    const { describeModelError, isTransientModelError } = await import("./driver");
    expect(describeModelError({ name: "AI_RetryError", lastError: { statusCode: 429 } })).toBe(
      "AI_RetryError 429",
    );
    expect(isTransientModelError("model/stream error: AI_RetryError 429")).toBe(true);
    expect(isTransientModelError("model/stream error: AI_APICallError 503")).toBe(true);
    expect(isTransientModelError("model error: AI_NoOutputGeneratedError")).toBe(true);
    expect(isTransientModelError("model/stream error: AI_RetryError")).toBe(true); // network, no status
    // Our own server failing is a real failure, not provider weather.
    expect(isTransientModelError("Error: eval token failed: HTTP 500")).toBe(false);
    expect(isTransientModelError("harness: MCP connect failed 503")).toBe(false);
    expect(isTransientModelError("model/stream error: AI_APICallError 400")).toBe(false);
    expect(isTransientModelError(undefined)).toBe(false);
  });
});
