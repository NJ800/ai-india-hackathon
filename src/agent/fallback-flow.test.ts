/**
 * The model fallback through a whole order, in-process: POST /api/chat → agent
 * loop → MCP → services → PGlite, with a model chain whose first link always
 * answers 429 (a rate-limited Gemini key). The second link, the scripted test
 * model standing in for the backup provider, must serve every call, and the
 * place_order gate must hold exactly as it does on the first link.
 */
import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";
import { readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as chatRoute } from "@/app/api/chat/route";
import { POST as signupRoute } from "@/app/api/auth/signup/route";
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "@/app/mcp/route";
import { loadDataset } from "@/server/data/dataset";
import { getDb, type Db } from "@/server/db/client";
import { orders } from "@/server/db/schema";
import { seedCatalog } from "@/server/db/seed";
import type { ServedCall } from "./fallback";
import { scriptModel } from "./script-model";

const ORIGIN = "http://twiggy.test";

/** Which link served each model call, in order. */
const served: ServedCall[] = [];
let primaryCalls = 0;

/** A first link that is always rate-limited, like an exhausted Gemini key. */
function rateLimitedModel(): LanguageModelV4 {
  const refuse = () => {
    primaryCalls++;
    throw new APICallError({
      message: "Resource has been exhausted",
      url: "https://example.test",
      requestBodyValues: {},
      statusCode: 429,
      isRetryable: true,
    });
  };
  return {
    specificationVersion: "v4",
    provider: "google.generative-ai",
    modelId: "gemini-3.5-flash-lite",
    supportedUrls: {},
    doGenerate: async () => refuse(),
    doStream: async () => refuse(),
  } as LanguageModelV4;
}

// Only the chain changes: chainModel is the real one, with the server-wide cooldown store.
vi.mock("./model", async (importActual) => {
  const actual = await importActual<typeof import("./model")>();
  return {
    ...actual,
    genieModel: async () =>
      actual.chainModel([rateLimitedModel(), scriptModel()], {
        onServe: (call) => served.push(call),
      }),
  };
});

let db: Db;
let ip = 0;

beforeAll(async () => {
  process.env.SIM_SPEED = "1";
  db = await getDb();
  await seedCatalog(db, loadDataset());
  // Genie's MCP client uses global fetch: route /mcp calls to the real route handler.
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    if (req.url.startsWith(`${ORIGIN}/mcp`)) {
      const handler = { GET: mcpGet, POST: mcpPost, DELETE: mcpDelete }[req.method];
      return handler ? handler(req) : new Response(null, { status: 405 });
    }
    return realFetch(input, init);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

async function signup(): Promise<{ cookie: string; id: string }> {
  const res = await signupRoute(
    new NextRequest(`${ORIGIN}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.8.0.${++ip}` },
      body: JSON.stringify({
        email: `fallback${Date.now()}${ip}@test.dev`,
        password: "correct horse battery",
        diet: "veg",
        city: "Bengaluru",
      }),
    }),
  );
  expect(res.status).toBe(201);
  const { user } = (await res.json()) as { user: { id: string } };
  return { cookie: res.headers.get("set-cookie")!.split(";")[0]!, id: user.id };
}

/** Sends one user message with the whole conversation; returns Genie's reply. */
async function say(cookie: string, messages: UIMessage[], text: string): Promise<UIMessage> {
  messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
  const res = await chatRoute(
    new NextRequest(`${ORIGIN}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ messages }),
    }),
  );
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  let reply: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream })) reply = message;
  messages.push(reply!);
  return reply!;
}

type ToolPart = { toolName: string; output?: { isError?: boolean; content: { text: string }[] } };
const tools = (m: UIMessage) =>
  m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];
const errorCode = (m: UIMessage, name: string) => {
  const part = tools(m).find((t) => t.toolName === name)!;
  return part.output?.isError
    ? (JSON.parse(part.output.content[0]!.text) as { code: string }).code
    : null;
};

describe("Gemini rate-limited → the backup link serves a whole Hinglish order", () => {
  it("search, add, preview, a refused same-turn place, then 'haan' places exactly one order", async () => {
    const { cookie, id } = await signup();
    const messages: UIMessage[] = [];

    const search = await say(cookie, messages, "search dosa");
    expect(tools(search).map((t) => t.toolName)).toEqual(["search_restaurants"]);

    // The gate still holds on the backup: a place in the same turn as the preview is refused.
    const rushed = await say(cookie, messages, "add D0001; preview; haan");
    expect(errorCode(rushed, "preview_order")).toBeNull();
    expect(errorCode(rushed, "place_order")).toBe("PREVIEW_NOT_SHOWN");
    expect((await db.select().from(orders).where(eq(orders.userId, id))).length).toBe(0);

    const placed = await say(cookie, messages, "haan");
    expect(errorCode(placed, "place_order")).toBeNull();
    expect((await db.select().from(orders).where(eq(orders.userId, id))).length).toBe(1);

    // Every model call was served by link 2 (links count from 1); the rate-limited link was tried,
    // then skipped for its cooldown instead of being hit on every step.
    expect(served.length).toBeGreaterThan(3);
    expect(new Set(served.map((call) => call.link))).toEqual(new Set([2]));
    expect(primaryCalls).toBe(1);
  });
});
