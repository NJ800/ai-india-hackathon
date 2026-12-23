import { describe, expect, it } from "vitest";
import {
  addServed,
  costUsd,
  servedCostUsd,
  servedKey,
  servedLine,
  summarize,
  type IntentResult,
} from "./report";

const result = (over: Partial<IntentResult>): IntentResult =>
  ({
    id: 1,
    text: "x",
    city: "Pune",
    expect: {},
    success: true,
    checks: {},
    violations: [],
    notes: [],
    turns: 1,
    tool_calls: 2,
    understood: true,
    natural: true,
    natural_failures: [],
    latency_ms: 1000,
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
    transcript: [],
    final: { order: null, cart: [] },
    ...over,
  }) as IntentResult;

describe("eval cost", () => {
  it("prices Gemini and Groq per 1M tokens; unknown models are n/a, never guessed", () => {
    expect(costUsd("gemini-3.5-flash-lite", 1_000_000, 1_000_000)).toBeCloseTo(2.8);
    expect(costUsd("openai/gpt-oss-120b", 1_000_000, 1_000_000)).toBeCloseTo(1.04);
    expect(costUsd("some-new-model", 10, 10)).toBeNull();
  });

  it("a run that fell back is priced per link that served it", () => {
    const served = {
      [servedKey(1, "gemini-3.5-flash-lite")]: {
        calls: 3,
        input_tokens: 1_000_000,
        output_tokens: 0,
      },
      [servedKey(3, "openai/gpt-oss-120b")]: {
        calls: 2,
        input_tokens: 1_000_000,
        output_tokens: 0,
      },
    };
    expect(servedCostUsd(served)).toBeCloseTo(0.3 + 0.33);
    expect(
      servedCostUsd({ [servedKey(1, "mystery")]: { calls: 1, input_tokens: 5, output_tokens: 5 } }),
    ).toBeNull();
  });

  it("the summary adds up each link's calls and tokens across intents", () => {
    const k1 = servedKey(1, "gemini-3.5-flash-lite");
    const k3 = servedKey(3, "openai/gpt-oss-120b");
    const s = summarize([
      result({ served: { [k1]: { calls: 2, input_tokens: 100, output_tokens: 10 } } }),
      result({
        served: {
          [k1]: { calls: 1, input_tokens: 50, output_tokens: 5 },
          [k3]: { calls: 4, input_tokens: 400, output_tokens: 40 },
        },
      }),
    ]);
    expect(s.served).toEqual({
      [k1]: { calls: 3, input_tokens: 150, output_tokens: 15 },
      [k3]: { calls: 4, input_tokens: 400, output_tokens: 40 },
    });
    expect(servedLine(s.served!)).toMatch(
      /^Model calls by fallback link: link 1 · gemini-3.5-flash-lite: 3 calls/,
    );
  });

  it("older results without per-link data still summarise", () => {
    expect(summarize([result({})]).served).toBeUndefined();
    expect(addServed({}, undefined)).toEqual({});
  });
});
