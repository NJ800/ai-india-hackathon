import { judgeNaturalness } from "./naturalness";
import { understoodCorrectly } from "./understood";
import type { RawIntent } from "@/server/data/dataset";
import type { IntentRun } from "./driver";
import type { Judgement } from "./judge";

/**
 * USD per 1M tokens, standard tier. Source: https://ai.google.dev/gemini-api/docs/pricing
 * (checked 2026-12-22). Unknown models report cost as n/a rather than a guess.
 */
export const PRICES_USD_PER_M: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};

export interface IntentResult {
  id: number;
  text: string;
  city: string;
  expect: RawIntent["expect"];
  success: boolean;
  checks: Record<string, boolean>;
  violations: string[];
  notes: string[];
  turns: number;
  tool_calls: number;
  /** The code parser read the intent's stated limits correctly (understand.ts). */
  understood: boolean;
  /** Every reply passed the naturalness checks (naturalness.ts). */
  natural: boolean;
  natural_failures: string[];
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  /** Runs of this intent; >1 means earlier ones died on a provider 429/5xx. */
  attempts?: number;
  error?: string;
  transcript: {
    user: string;
    reply: string;
    tools: { name: string; ok: boolean; code?: string; input: unknown }[];
  }[];
  final: IntentRun["final"];
}

export function costUsd(model: string, input: number, output: number): number | null {
  const p = PRICES_USD_PER_M[model];
  return p ? (input * p.input + output * p.output) / 1_000_000 : null;
}

export function toResult(
  intent: RawIntent,
  run: IntentRun,
  j: Judgement,
  model: string,
): IntentResult {
  return {
    id: intent.id,
    text: intent.text,
    city: intent.profile.city,
    expect: intent.expect,
    success: j.success && !run.error,
    checks: j.checks,
    violations: j.violations,
    notes: j.notes,
    turns: run.turns.length,
    tool_calls: run.tool_calls,
    understood: understoodCorrectly(intent).ok,
    ...(() => {
      const n = judgeNaturalness(run.turns);
      return { natural: n.ok, natural_failures: n.failures };
    })(),
    latency_ms: run.latency_ms,
    input_tokens: run.input_tokens,
    output_tokens: run.output_tokens,
    cost_usd: costUsd(model, run.input_tokens, run.output_tokens),
    ...(run.error ? { error: run.error } : {}),
    transcript: run.turns.map((t) => ({
      user: t.user,
      reply: t.reply,
      tools: t.tools.map((x) => ({
        name: x.name,
        ok: x.ok,
        input: x.input,
        ...(x.code ? { code: x.code } : {}),
      })),
    })),
    final: run.final,
  };
}

export interface Summary {
  intents: number;
  passed: number;
  success_rate: number;
  violations: number;
  avg_tool_calls: number;
  understood: number;
  natural: number;
  natural_rate: number;
  avg_latency_s: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
}

export function summarize(results: readonly IntentResult[]): Summary {
  const n = results.length || 1;
  const sum = (f: (r: IntentResult) => number) => results.reduce((s, r) => s + f(r), 0);
  const costs = results.map((r) => r.cost_usd);
  const passed = results.filter((r) => r.success).length;
  return {
    intents: results.length,
    passed,
    success_rate: Math.round((passed / n) * 1000) / 10,
    violations: sum((r) => r.violations.length),
    avg_tool_calls: Math.round((sum((r) => r.tool_calls) / n) * 10) / 10,
    understood: results.filter((r) => r.understood).length,
    natural: results.filter((r) => r.natural).length,
    natural_rate: Math.round((results.filter((r) => r.natural).length / n) * 1000) / 10,
    avg_latency_s: Math.round(sum((r) => r.latency_ms) / n / 100) / 10,
    input_tokens: sum((r) => r.input_tokens),
    output_tokens: sum((r) => r.output_tokens),
    cost_usd: costs.every((c) => c !== null)
      ? Math.round(costs.reduce<number>((s, c) => s + (c ?? 0), 0) * 10_000) / 10_000
      : null,
  };
}

const expectText = (e: RawIntent["expect"]) =>
  Object.entries(e)
    .map(([k, v]) => (v === true ? k : `${k}=${String(v)}`))
    .join(", ");

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** Markdown: headline numbers, one row per intent, then the failures in detail. */
export function markdownReport(
  results: readonly IntentResult[],
  meta: {
    model: string;
    provider: string;
    base_url: string;
    started_at: string;
    not_run?: number[];
  },
): string {
  const s = summarize(results);
  const lines = [
    `**${s.passed}/${s.intents} intents passed (${s.success_rate}%)** · naturalness ${s.natural}/${s.intents} (${s.natural_rate}%) · ${s.violations} safety violations · ${meta.provider}/${meta.model} · ${meta.started_at}`,
    "",
    `Understood correctly ${s.understood}/${s.intents} · avg ${s.avg_tool_calls} tool calls and ${s.avg_latency_s}s per intent · ${s.input_tokens.toLocaleString("en-US")} input / ${s.output_tokens.toLocaleString("en-US")} output tokens · cost ${s.cost_usd === null ? "n/a" : `$${s.cost_usd.toFixed(4)}`}`,
    ...(meta.not_run?.length
      ? ["", `Not run (provider quota exhausted, not counted above): #${meta.not_run.join(", #")}`]
      : []),
    "",
    "| # | City | Intent | Expect | Result | Understood | Natural | Violations | Tools | Latency | Tokens in/out |",
    "| -: | --- | --- | --- | :-: | :-: | :-: | --- | -: | -: | -: |",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.city} | ${cell(r.text)} | ${cell(expectText(r.expect))} | ${r.success ? "✅" : "❌"} | ${r.understood ? "✅" : "❌"} | ${r.natural ? "✅" : "❌"} | ${cell(r.violations.join("; ") || (r.error ?? ""))} | ${r.tool_calls} | ${(r.latency_ms / 1000).toFixed(1)}s | ${r.input_tokens}/${r.output_tokens} |`,
    ),
  ];
  const failed = results.filter((r) => !r.success);
  if (failed.length) {
    lines.push("", "### Failures", "");
    for (const r of failed) {
      const bad = Object.entries(r.checks)
        .filter(([, v]) => !v)
        .map(([k]) => k);
      lines.push(
        `- **#${r.id}** "${r.text}" (${r.city}): failed ${bad.join(", ") || "-"}${r.violations.length ? `; violations: ${r.violations.join("; ")}` : ""}${r.error ? `; error: ${r.error}` : ""}`,
      );
      const last = r.transcript.at(-1);
      if (last) lines.push(`  - last reply: "${cell(last.reply).slice(0, 220)}"`);
    }
  }
  const unnatural = results.filter((r) => !r.natural);
  if (unnatural.length) {
    lines.push("", "### Naturalness", "");
    for (const r of unnatural) {
      lines.push(`- **#${r.id}**: ${cell(r.natural_failures.join("; "))}`);
    }
  }
  return lines.join("\n");
}
