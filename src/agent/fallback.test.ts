import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { APICallError } from "@ai-sdk/provider";
import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatErrorMessage } from "./errors";
import { COOLDOWN_MS, shouldFallBack, withFallback } from "./fallback";

const apiError = (
  statusCode?: number,
  isRetryable = statusCode === 429 || (statusCode ?? 0) >= 500,
) =>
  new APICallError({
    message: `HTTP ${statusCode ?? "network"}`,
    url: "https://example.invalid",
    requestBodyValues: {},
    statusCode,
    isRetryable,
  });

const streamResult = (text: string) => ({
  stream: new ReadableStream({
    start(c) {
      c.enqueue({ type: "text-start", id: "1" });
      c.enqueue({ type: "text-delta", id: "1", delta: text });
      c.enqueue({ type: "text-end", id: "1" });
      c.enqueue({
        type: "finish",
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
      });
      c.close();
    },
  }),
});

/** A model that fails with `err` (if given) and otherwise streams its name. */
function link(name: string, err?: Error) {
  return new MockLanguageModelV4({
    provider: name,
    modelId: name,
    doStream: async () => {
      if (err) throw err;
      return streamResult(name) as never;
    },
    doGenerate: async () => {
      if (err) throw err;
      return {
        content: [{ type: "text", text: name }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      } as never;
    },
  });
}

const opts = { prompt: [] } as unknown as LanguageModelV4CallOptions;

async function textOf(m: LanguageModelV4) {
  const { stream } = await m.doStream(opts);
  let out = "";
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    if (value.type === "text-delta") out += value.delta;
  }
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("shouldFallBack", () => {
  it("falls back on rate limits, server errors and network failures", () => {
    expect(shouldFallBack(apiError(429))).toBe(true);
    expect(shouldFallBack(apiError(500))).toBe(true);
    expect(shouldFallBack(apiError(503))).toBe(true);
    expect(shouldFallBack(apiError(undefined, true))).toBe(true); // could not connect
    expect(shouldFallBack(new TypeError("fetch failed"))).toBe(true); // raw fetch failure
  });
  it("does not fall back on request or key errors, aborts, or unknown errors", () => {
    expect(shouldFallBack(apiError(400))).toBe(false);
    expect(shouldFallBack(apiError(401))).toBe(false);
    expect(shouldFallBack(apiError(403))).toBe(false);
    expect(shouldFallBack(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(false);
    expect(shouldFallBack(new Error("boom"))).toBe(false);
    expect(shouldFallBack(new TypeError("Cannot read properties of undefined"))).toBe(false);
  });
});

describe("withFallback", () => {
  it("uses the primary when it works; backups are never called", async () => {
    const a = link("a");
    const b = link("b");
    const m = withFallback([a, b], { now: () => 0 });
    expect(await textOf(m)).toBe("a");
    expect(b.doStreamCalls).toHaveLength(0);
  });

  it("primary 429 → link 2; link 2 also 429 → link 3", async () => {
    const m = withFallback([link("a", apiError(429)), link("b", apiError(429)), link("c")], {
      now: () => 0,
    });
    expect(await textOf(m)).toBe("c");
  });

  it("500 and network errors fall back; 400 and 401 are thrown as they are", async () => {
    expect(
      await textOf(withFallback([link("a", apiError(500)), link("b")], { now: () => 0 })),
    ).toBe("b");
    expect(
      await textOf(
        withFallback([link("a", apiError(undefined, true)), link("b")], { now: () => 0 }),
      ),
    ).toBe("b");
    for (const status of [400, 401]) {
      const b = link("b");
      await expect(
        withFallback([link("a", apiError(status)), b], { now: () => 0 }).doStream(opts),
      ).rejects.toMatchObject({ statusCode: status });
      expect(b.doStreamCalls).toHaveLength(0);
    }
  });

  it("a 429'd link is skipped for the cooldown, then tried again", async () => {
    let t = 0;
    let aFails = true;
    const a = new MockLanguageModelV4({
      modelId: "a",
      doStream: async () => {
        if (aFails) throw apiError(429);
        return streamResult("a") as never;
      },
    });
    const m = withFallback([a, link("b")], { now: () => t });
    expect(await textOf(m)).toBe("b");
    expect(a.doStreamCalls).toHaveLength(1);

    t = COOLDOWN_MS - 1;
    aFails = false;
    expect(await textOf(m)).toBe("b"); // still cooling down: a is not called
    expect(a.doStreamCalls).toHaveLength(1);

    t = COOLDOWN_MS + 1;
    expect(await textOf(m)).toBe("a"); // tried again
    expect(a.doStreamCalls).toHaveLength(2);
  });

  it("chains that share a cooldown store skip a 429'd link across requests", async () => {
    // The chat route builds a new chain for every request; the store outlives them.
    const cooldowns = new Map<string, number>();
    const a = new MockLanguageModelV4({
      modelId: "a",
      doStream: async () => {
        throw apiError(429);
      },
    });
    const first = withFallback([a, link("b")], { now: () => 0, cooldowns });
    expect(await textOf(first)).toBe("b");
    const second = withFallback([a, link("b")], { now: () => 1_000, cooldowns });
    expect(await textOf(second)).toBe("b");
    expect(a.doStreamCalls).toHaveLength(1);
  });

  it("all links rate-limited → the last error, which the chat shows as 'busy'", async () => {
    const m = withFallback([link("a", apiError(429)), link("b", apiError(503))], { now: () => 0 });
    const err = await Promise.resolve(m.doStream(opts)).catch((e: unknown) => e);
    expect(err).toMatchObject({ statusCode: 503 });
    expect(chatErrorMessage(err)).toMatch(/busy/);
  });

  it("when every link is cooling down it still tries them rather than failing", async () => {
    let t = 0;
    let fail = true;
    const a = new MockLanguageModelV4({
      modelId: "a",
      doStream: async () => {
        if (fail) throw apiError(429);
        return streamResult("a") as never;
      },
    });
    const m = withFallback([a, link("b", apiError(429))], { now: () => t });
    await expect(m.doStream(opts)).rejects.toMatchObject({ statusCode: 429 });
    t = 1000;
    fail = false;
    expect(await textOf(m)).toBe("a");
  });

  it("doGenerate falls back the same way", async () => {
    const m = withFallback([link("a", apiError(429)), link("b")], { now: () => 0 });
    const r = await m.doGenerate(opts);
    expect(r.content).toEqual([{ type: "text", text: "b" }]);
  });

  it("logs the switch by link number and status only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await textOf(withFallback([link("a", apiError(429)), link("b")], { now: () => 0 }));
    expect(warn).toHaveBeenCalledWith("[genie] model fallback: link 1 → 2 (429)");
  });
});

describe("real provider errors are classified correctly (fake HTTP, no network)", () => {
  const respond = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const offline = async () => {
    throw new TypeError("fetch failed");
  };
  const callOpts = {
    prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
  } as unknown as LanguageModelV4CallOptions;
  const errorOf = (m: LanguageModelV4) =>
    Promise.resolve(m.doStream(callOpts)).then(
      () => null,
      (e: unknown) => e,
    );
  const googleBody = (code: number, status: string) => ({ error: { code, message: "x", status } });
  const groqBody = { error: { message: "x", type: "x" } };

  it("Gemini 429 / 503 / offline → fall back; 400 / 403 → no", async () => {
    const g = (fetch: typeof globalThis.fetch) => createGoogle({ apiKey: "k", fetch })("m");
    expect(
      shouldFallBack(await errorOf(g(respond(429, googleBody(429, "RESOURCE_EXHAUSTED"))))),
    ).toBe(true);
    expect(shouldFallBack(await errorOf(g(respond(503, googleBody(503, "UNAVAILABLE")))))).toBe(
      true,
    );
    expect(shouldFallBack(await errorOf(g(offline)))).toBe(true);
    expect(
      shouldFallBack(await errorOf(g(respond(400, googleBody(400, "INVALID_ARGUMENT"))))),
    ).toBe(false);
    expect(
      shouldFallBack(await errorOf(g(respond(403, googleBody(403, "PERMISSION_DENIED"))))),
    ).toBe(false);
  });

  it("Groq 429 / 500 → fall back; 401 → no", async () => {
    const q = (fetch: typeof globalThis.fetch) => createGroq({ apiKey: "k", fetch })("m");
    expect(shouldFallBack(await errorOf(q(respond(429, groqBody))))).toBe(true);
    expect(shouldFallBack(await errorOf(q(respond(500, groqBody))))).toBe(true);
    expect(shouldFallBack(await errorOf(q(respond(401, groqBody))))).toBe(false);
  });
});

describe("through streamText (as Genie calls it)", () => {
  it("a rate-limited primary is answered by the backup at once, with no SDK retry delay", async () => {
    const { streamText } = await import("ai");
    const a = link("a", apiError(429));
    const started = Date.now();
    const result = streamText({ model: withFallback([a, link("b")]), prompt: "hi" });
    expect(await result.text).toBe("b");
    expect(a.doStreamCalls).toHaveLength(1); // the SDK did not retry the limited key
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("onServe: which link answered, with its tokens (for eval cost per provider)", () => {
  it("reports the serving link and the tokens from the stream's finish part", async () => {
    const served: unknown[] = [];
    const m = withFallback([link("a", apiError(429)), link("b")], {
      now: () => 0,
      onServe: (s) => served.push(s),
    });
    expect(await textOf(m)).toBe("b"); // the stream is passed through unchanged
    expect(served).toEqual([{ link: 2, modelId: "b", inputTokens: 1, outputTokens: 1 }]);
  });

  it("reports doGenerate calls too, and nothing for a failed call", async () => {
    const served: unknown[] = [];
    const ok = withFallback([link("a")], { now: () => 0, onServe: (s) => served.push(s) });
    await ok.doGenerate(opts);
    expect(served).toEqual([{ link: 1, modelId: "a", inputTokens: 1, outputTokens: 1 }]);

    const failing = withFallback([link("a", apiError(400))], {
      now: () => 0,
      onServe: (s) => served.push(s),
    });
    await expect(Promise.resolve(failing.doGenerate(opts))).rejects.toBeTruthy();
    expect(served).toHaveLength(1);
  });
});
