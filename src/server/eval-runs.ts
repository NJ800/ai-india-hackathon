import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Committed eval results (evals/results/*.json, written by `pnpm eval`), read
 * for the public /evals page at build time. Files that don't parse are skipped,
 * never shown half-read.
 */

const toolSchema = z.object({ name: z.string(), ok: z.boolean() });
const resultSchema = z.object({
  id: z.number(),
  text: z.string(),
  city: z.string().optional(),
  success: z.boolean(),
  checks: z.record(z.string(), z.boolean()).default({}),
  violations: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
  turns: z.number().default(0),
  tool_calls: z.number().default(0),
  latency_ms: z.number().default(0),
  transcript: z
    .array(
      z.object({
        user: z.string(),
        reply: z.string().default(""),
        tools: z.array(toolSchema).default([]),
      }),
    )
    .default([]),
});

const runSchema = z.object({
  meta: z.object({
    model: z.string(),
    provider: z.string().optional(),
    started_at: z.string(),
    not_run: z.array(z.number()).optional(),
  }),
  summary: z.object({
    intents: z.number(),
    passed: z.number(),
    success_rate: z.number(),
    violations: z.number(),
    avg_tool_calls: z.number(),
    avg_latency_s: z.number(),
    input_tokens: z.number().optional(),
    output_tokens: z.number().optional(),
    /** null when a model in the run has no known price. */
    cost_usd: z.number().nullable(),
    /** Calls and tokens per fallback link, when the run recorded them. */
    served: z
      .record(
        z.string(),
        z.object({ calls: z.number(), input_tokens: z.number(), output_tokens: z.number() }),
      )
      .optional(),
  }),
  results: z.array(resultSchema),
});

export type EvalRun = z.infer<typeof runSchema> & {
  file: string;
  kind: "full" | "hinglish" | "subset";
  /** Intents the harness never ran (model quota ran out): the score is incomplete. */
  cut_short: boolean;
};

const FULL_MIN_INTENTS = 25;
const HINGLISH_MIN_ID = 101;

export function classify(run: z.infer<typeof runSchema>): Pick<EvalRun, "kind" | "cut_short"> {
  const ids = run.results.map((r) => r.id);
  const kind =
    ids.length > 0 && ids.every((id) => id >= HINGLISH_MIN_ID)
      ? "hinglish"
      : run.summary.intents >= FULL_MIN_INTENTS
        ? "full"
        : "subset";
  return { kind, cut_short: (run.meta.not_run?.length ?? 0) > 0 };
}

/** All parseable runs, newest first. */
// /evals is prerendered at build time, so these reads never need to be traced into a function bundle.
export function loadEvalRuns(
  dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "evals", "results"),
): EvalRun[] {
  let files: string[];
  try {
    files = readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const runs: EvalRun[] = [];
  for (const file of files) {
    try {
      const parsed = runSchema.safeParse(
        JSON.parse(readFileSync(/*turbopackIgnore: true*/ path.join(dir, file), "utf8")),
      );
      if (parsed.success) runs.push({ ...parsed.data, file, ...classify(parsed.data) });
    } catch {
      // unreadable JSON: skip
    }
  }
  return runs.sort((a, b) => b.meta.started_at.localeCompare(a.meta.started_at));
}

/** The newest complete run of a kind (not cut short by quota), else the newest of that kind. */
export function latest(runs: EvalRun[], kind: EvalRun["kind"]): EvalRun | undefined {
  const ofKind = runs.filter((r) => r.kind === kind);
  return ofKind.find((r) => !r.cut_short) ?? ofKind[0];
}
