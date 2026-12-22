import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { latest, loadEvalRuns } from "./eval-runs";

const run = (
  startedAt: string,
  ids: number[],
  extra: { not_run?: number[]; passed?: number } = {},
) => ({
  meta: { model: "m", started_at: startedAt, not_run: extra.not_run ?? [] },
  summary: {
    intents: ids.length,
    passed: extra.passed ?? ids.length,
    success_rate: 100,
    violations: 0,
    avg_tool_calls: 3,
    avg_latency_s: 10,
    cost_usd: 0.01,
  },
  results: ids.map((id) => ({ id, text: `intent ${id}`, success: true })),
});

describe("eval runs", () => {
  it("reads the committed results: every run parses, and there is a full and a Hinglish run", () => {
    const runs = loadEvalRuns();
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.map((r) => r.meta.started_at)).toEqual(
      [...runs.map((r) => r.meta.started_at)].sort().reverse(),
    );
    expect(latest(runs, "full")?.summary.intents).toBeGreaterThanOrEqual(25);
    expect(latest(runs, "hinglish")?.results.every((r) => r.id >= 101)).toBe(true);
  });

  it("classifies runs, prefers complete ones, and skips files that don't parse", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "evals-"));
    const ids25 = Array.from({ length: 25 }, (_, i) => i + 1);
    writeFileSync(path.join(dir, "a.json"), JSON.stringify(run("2026-01-01T00:00:00Z", ids25)));
    writeFileSync(
      path.join(dir, "b.json"),
      JSON.stringify(run("2026-01-02T00:00:00Z", ids25, { not_run: [20, 21] })),
    );
    writeFileSync(
      path.join(dir, "c.json"),
      JSON.stringify(run("2026-01-03T00:00:00Z", [101, 102])),
    );
    writeFileSync(path.join(dir, "d.json"), JSON.stringify(run("2026-01-04T00:00:00Z", [1, 5])));
    writeFileSync(path.join(dir, "broken.json"), "{ nope");
    writeFileSync(path.join(dir, "wrong.json"), JSON.stringify({ meta: {} }));
    writeFileSync(path.join(dir, "notes.md"), "# not json");

    const runs = loadEvalRuns(dir);
    expect(runs.map((r) => [r.file, r.kind, r.cut_short])).toEqual([
      ["d.json", "subset", false],
      ["c.json", "hinglish", false],
      ["b.json", "full", true],
      ["a.json", "full", false],
    ]);
    // The newest full run was cut short by quota, so the newest complete one is shown.
    expect(latest(runs, "full")?.file).toBe("a.json");
  });

  it("a missing folder means no runs, not a crash", () => {
    expect(loadEvalRuns(path.join(tmpdir(), "does-not-exist-evals"))).toEqual([]);
  });
});
