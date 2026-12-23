/**
 * `pnpm eval [--n 25|40] [--ids 1,5,101] [--hinglish] [--conversation] [--base-url https://...]`
 *
 * Runs dataset intents end-to-end through the same Genie code as the web chat
 * (src/evals/driver.ts), judges each from MCP state (src/evals/judge.ts), and
 * writes evals/results/<timestamp>.json + .md and the README table.
 *
 * Without --base-url it builds if needed, seeds local PGlite and starts
 * `next start` on a free port. The LLM comes from LLM_PROVIDER / LLM_MODEL and
 * the matching API key in .env (never printed).
 *
 * Free-tier keys hit 429s. --delay <s> (default 4) waits between intents, and an
 * intent whose model call failed with 429/5xx is re-run from scratch (fresh user)
 * up to --retries times (default 3) with backoff. Attempts are recorded.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { genieModel } from "../src/agent/model";
import { env } from "../src/env";
import { loadDataset } from "../src/server/data/dataset";
import { CONVERSATION_INTENTS, CONVERSATION_SCRIPTS } from "../src/evals/conversation-intents";
import { HINGLISH_INTENTS, judgeScript, USER_SCRIPTS } from "../src/evals/hinglish-intents";

const SCRIPTS = { ...USER_SCRIPTS, ...CONVERSATION_SCRIPTS };
import {
  describeModelError,
  isTransientModelError,
  runIntent,
  type IntentRun,
} from "../src/evals/driver";
import { indexDataset, judgeIntent } from "../src/evals/judge";
import {
  markdownReport,
  servedKey,
  summarize,
  toResult,
  type IntentResult,
  type ServedUsage,
} from "../src/evals/report";
import { startLocalServer, type LocalServer } from "./lib/local-server";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const README_START = "<!-- eval:start -->";
const README_END = "<!-- eval:end -->";

async function main(): Promise<number> {
  const e = env();
  // Which fallback link served each model call, per intent (priced per provider).
  let served: ServedUsage = {};
  const model = await genieModel(e, {
    onServe: (call) => {
      const u = (served[servedKey(call.link, call.modelId)] ??= {
        calls: 0,
        input_tokens: 0,
        output_tokens: 0,
      });
      u.calls++;
      u.input_tokens += call.inputTokens;
      u.output_tokens += call.outputTokens;
    },
  }); // fails fast (503-style message) if no key is set
  const dataset = loadDataset();
  const ds = indexDataset(dataset);

  const ids = arg("ids")
    ?.split(",")
    .map((s) => Number(s.trim()));
  const n = Number(arg("n") ?? 25);
  // --hinglish runs the 8 extra Hinglish intents (ids 101+), --conversation the 10
  // multi-turn conversation intents (111+); --ids can pick from every set.
  const all = [...dataset.intents, ...HINGLISH_INTENTS, ...CONVERSATION_INTENTS];
  const intents = process.argv.includes("--hinglish")
    ? HINGLISH_INTENTS
    : process.argv.includes("--conversation")
      ? CONVERSATION_INTENTS
      : ids
        ? all.filter((i) => ids.includes(i.id))
        : dataset.intents.slice(0, n);

  let server: LocalServer | null = null;
  let base = arg("base-url")?.replace(/\/$/, "");
  if (!base) {
    server = await startLocalServer({ SIM_SPEED: "100" }, { quiet: true });
    if (!server) return 1;
    base = server.base;
  }

  const delayMs = Number(arg("delay") ?? 4) * 1000;
  const retries = Number(arg("retries") ?? 3);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const attempt = async (intent: (typeof intents)[number]): Promise<IntentRun> => {
    try {
      return await runIntent(intent, { baseUrl: base, model, script: SCRIPTS[intent.id] });
    } catch (err) {
      // AI SDK errors (AI_*) are the model's; anything else is ours (eval token, /mcp) and is
      // never retried as "provider weather". Model errors: name + status only, no bodies.
      const msg =
        err instanceof Error && err.name.startsWith("AI_")
          ? `model error: ${describeModelError(err)}`
          : `harness: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
      return {
        intent_id: intent.id,
        turns: [],
        final: { order: null, cart: [] },
        tool_calls: 0,
        input_tokens: 0,
        output_tokens: 0,
        latency_ms: 0,
        error: msg.slice(0, 300),
      };
    }
  };

  // The dataset judge, plus the scripted checks (language, checkout pointer) for 101+.
  const judge = (intent: (typeof intents)[number], run: IntentRun) => {
    const j = judgeIntent(intent, ds, run.turns, run.final);
    const extra = judgeScript(SCRIPTS[intent.id], run.turns, run.final.order !== null, {
      order: run.final.order,
      prior: run.prior,
    });
    const checks = { ...j.checks, ...extra };
    return { ...j, checks, success: j.success && Object.values(extra).every(Boolean) };
  };

  const started = new Date();
  console.log(`Eval: ${intents.length} intents · ${e.LLM_PROVIDER}/${e.LLM_MODEL} · ${base}\n`);
  const results: IntentResult[] = [];
  const notRun: number[] = [];
  let exhaustedInARow = 0;
  try {
    for (const intent of intents) {
      // Two intents in a row that still hit 429/5xx after every retry: the quota is gone.
      // Record the rest as "not run" instead of reporting them as agent failures.
      if (exhaustedInARow >= 2) {
        notRun.push(intent.id);
        continue;
      }
      served = {};
      let run = await attempt(intent);
      let judgement = judge(intent, run);
      let attempts = 1;
      // Retry only a provider failure, and never one that already broke a rule: those count.
      while (
        isTransientModelError(run.error) &&
        judgement.violations.length === 0 &&
        attempts <= retries
      ) {
        const wait = 20_000 * attempts;
        console.log(`  … #${intent.id} ${run.error}; retrying in ${wait / 1000}s`);
        await sleep(wait);
        served = {};
        run = await attempt(intent);
        judgement = judge(intent, run);
        attempts++;
      }
      exhaustedInARow = isTransientModelError(run.error) ? exhaustedInARow + 1 : 0;
      const result: IntentResult = {
        ...toResult(intent, run, judgement, e.LLM_MODEL, served),
        attempts,
      };
      results.push(result);
      console.log(
        `${result.success ? "PASS" : "FAIL"} #${intent.id} ${intent.text.slice(0, 50).padEnd(50)} ` +
          `${result.tool_calls} tools ${(result.latency_ms / 1000).toFixed(1)}s` +
          (result.violations.length ? `  ⚠ ${result.violations.join("; ")}` : "") +
          (result.error ? `  ✖ ${result.error}` : "") +
          (attempts > 1 ? `  (attempt ${attempts})` : ""),
      );
      await sleep(delayMs);
    }
  } finally {
    server?.stop();
  }

  const meta = {
    provider: e.LLM_PROVIDER,
    model: e.LLM_MODEL,
    base_url: server ? "local next start" : base,
    started_at: started.toISOString(),
    not_run: notRun,
  };
  const summary = summarize(results);
  const dir = path.join(process.cwd(), "evals", "results");
  mkdirSync(dir, { recursive: true });
  const stamp = started.toISOString().replace(/[:.]/g, "-");
  const md = markdownReport(results, meta);
  writeFileSync(
    path.join(dir, `${stamp}.json`),
    JSON.stringify({ meta, summary, results }, null, 2),
  );
  writeFileSync(path.join(dir, `${stamp}.md`), `# Eval ${meta.started_at}\n\n${md}\n`);

  const readmePath = path.join(process.cwd(), "README.md");
  const readme = readFileSync(readmePath, "utf8");
  const a = readme.indexOf(README_START);
  const b = readme.indexOf(README_END);
  // Only a full dataset run (--n) replaces the README table: not a subset (--ids,
  // --hinglish), and not a run cut short by the provider quota.
  const subset =
    ids !== undefined ||
    process.argv.includes("--hinglish") ||
    process.argv.includes("--conversation");
  if (subset)
    console.log("README table not updated: subset run (--ids / --hinglish / --conversation).");
  else if (notRun.length) console.log("README table not updated: not every intent ran.");
  else if (a >= 0 && b > a) {
    writeFileSync(
      readmePath,
      `${readme.slice(0, a + README_START.length)}\n\n${md}\n\nFull results: \`evals/results/${stamp}.json\`\n\n${readme.slice(b)}`,
    );
  }

  if (notRun.length) console.log(`\nNot run (provider quota): #${notRun.join(", #")}`);
  console.log(`\n${md.split("\n")[0]}\nWrote evals/results/${stamp}.{json,md}`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? `${err.name}: ${err.message}` : err);
    process.exit(1);
  },
);
