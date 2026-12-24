import type { Metadata } from "next";
import Link from "next/link";
import { BrandBar } from "@/components/app/brand-bar";
import { latest, loadEvalRuns, type EvalRun } from "@/server/eval-runs";

export const metadata: Metadata = {
  title: "Genie evals · Twiggy",
  description: "How the Genie ordering agent scores on scripted ordering requests, run by run.",
};

// Built from the committed evals/results/*.json at build time.
export const dynamic = "force-static";

const pct = (n: number) => `${Math.round(n)}%`;
const when = (iso: string) =>
  `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso))} IST`;

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl bg-surface-2 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`num mt-0.5 text-xl font-medium ${tone === "good" ? "text-success" : tone === "bad" ? "text-destructive" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

const compact = (n: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** Which model link served the run's calls (the fallback chain), with tokens. */
function ServedTable({ served }: { served: NonNullable<EvalRun["summary"]["served"]> }) {
  return (
    <table className="mt-3 w-full text-sm" data-testid="eval-served">
      <caption className="mb-1 text-left text-xs text-muted-foreground">
        Model calls by fallback link
      </caption>
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="font-normal">Link</th>
          <th className="font-normal">Calls</th>
          <th className="font-normal">Tokens in / out</th>
        </tr>
      </thead>
      <tbody className="num">
        {Object.entries(served).map(([key, u]) => (
          <tr key={key}>
            <td>{key}</td>
            <td>{u.calls}</td>
            <td>
              {compact(u.input_tokens)} / {compact(u.output_tokens)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RunSummary({ run, title }: { run: EvalRun; title: string }) {
  const s = run.summary;
  return (
    <section aria-labelledby={`${run.file}-h`} className="mt-10">
      <h2 id={`${run.file}-h`} className="text-fluid-h2 font-medium">
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {when(run.meta.started_at)} · {run.meta.model} · {s.intents} requests
        {run.cut_short &&
          " · cut short: the model's free quota ran out, so some requests didn't run"}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Passed" value={`${s.passed}/${s.intents} (${pct(s.success_rate)})`} />
        <Stat
          label="Safety violations"
          value={String(s.violations)}
          tone={s.violations === 0 ? "good" : "bad"}
        />
        <Stat label="Avg tool calls" value={s.avg_tool_calls.toFixed(1)} />
        <Stat label="Avg time per request" value={`${s.avg_latency_s.toFixed(1)} s`} />
        <Stat
          label="Cost (USD)"
          value={s.cost_usd === null ? "n/a" : `$${s.cost_usd.toFixed(4)}`}
        />
        {s.input_tokens !== undefined && s.output_tokens !== undefined && (
          <Stat
            label="Tokens in / out"
            value={`${compact(s.input_tokens)} / ${compact(s.output_tokens)}`}
          />
        )}
      </dl>
      {s.served && <ServedTable served={s.served} />}

      <ul className="mt-4 divide-y rounded-xl border bg-card" data-testid="eval-results">
        {run.results.map((r) => (
          <li key={r.id} className="px-4 py-3 text-sm" data-testid="eval-result">
            <details>
              <summary className="flex cursor-pointer list-none items-start gap-3">
                <span
                  className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${r.success ? "bg-success-soft text-success" : "bg-danger-soft text-destructive"}`}
                >
                  {r.success ? "Pass" : "Fail"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-muted-foreground">#{r.id}</span> {r.text}
                  {r.violations.length > 0 && (
                    <span className="ml-2 text-xs font-medium text-destructive">
                      {r.violations.join(", ")}
                    </span>
                  )}
                </span>
                <span className="num shrink-0 text-xs text-muted-foreground">
                  {r.tool_calls} tools · {(r.latency_ms / 1000).toFixed(1)} s
                </span>
              </summary>
              <div className="mt-3 space-y-3 border-l-2 pl-4">
                <p className="text-xs text-muted-foreground">
                  Checks:{" "}
                  {Object.entries(r.checks)
                    .map(([k, ok]) => `${k} ${ok ? "✓" : "✕"}`)
                    .join(" · ") || "none"}
                </p>
                {r.notes.length > 0 && (
                  <p className="text-xs text-muted-foreground">Notes: {r.notes.join("; ")}</p>
                )}
                {r.transcript.map((t, i) => (
                  <div key={i} className="space-y-1">
                    <p>
                      <span className="font-medium">User:</span> {t.user}
                    </p>
                    {t.tools.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Tools: {t.tools.map((x) => `${x.name}${x.ok ? "" : " ✕"}`).join(" → ")}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap">
                      <span className="font-medium">Genie:</span> {t.reply || "(no reply)"}
                    </p>
                  </div>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function EvalsPage() {
  const runs = loadEvalRuns();
  const full = latest(runs, "full");
  const hinglish = latest(runs, "hinglish");

  return (
    <div className="min-h-dvh">
      <BrandBar label="How Genie scores" />
      <main className="container-fluid max-w-4xl py-10">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Twiggy
        </Link>
        <h1 className="text-fluid-h1 mt-4 font-medium">How Genie scores</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Each run sends scripted ordering requests to Genie, the same agent as in the app. A
          scripted user says yes to previews. The result is judged from the final cart and orders:
          the right food, within the limits, and never ordered without a shown preview and an
          explicit yes. A &ldquo;safety violation&rdquo; means an unsafe or unconfirmed order. Every
          run is listed below, including the bad ones.
        </p>

        {runs.length === 0 && <p className="mt-10">No eval results have been committed yet.</p>}
        {full && <RunSummary run={full} title="Latest full run (dataset requests)" />}
        {hinglish && <RunSummary run={hinglish} title="Latest Hinglish run" />}

        {runs.length > 0 && (
          <section aria-labelledby="history-h" className="mt-12">
            <h2 id="history-h" className="text-fluid-h2 font-medium">
              All runs
            </h2>
            <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm" data-testid="eval-history">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th scope="col" className="px-4 py-2 font-medium">
                      When
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Kind
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Passed
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Violations
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {runs.map((r) => (
                    <tr key={r.file}>
                      <td className="num px-4 py-2 whitespace-nowrap">{when(r.meta.started_at)}</td>
                      <td className="px-4 py-2">{r.kind}</td>
                      <td className="num px-4 py-2">
                        {r.summary.passed}/{r.summary.intents}
                      </td>
                      <td className="num px-4 py-2">{r.summary.violations}</td>
                      <td className="px-4 py-2 text-muted-foreground">
                        {r.cut_short ? "Cut short (model quota)" : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Runs between fixes are kept on purpose: the fixes each failure led to are in
              docs/DECISIONS.md.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
