/**
 * Replays a fixed conversation through the same Genie code as the web chat
 * (connectMcp + runGenieTurn, gate included), against a local `next start`
 * or --base-url, and prints each turn: the user's words, every tool call and
 * the reply. For reproducing chat bugs with the real model.
 *
 *   pnpm tsx scripts/replay.ts --file evals/replays/language-pack.json [--base-url URL]
 *
 * File: { "profile": { diet, allergens, city, budget? }, "turns": ["...", "..."] }
 */
import { readFileSync, writeFileSync } from "node:fs";
import { readUIMessageStream, type UIMessage } from "ai";
import { connectMcp, runGenieTurn } from "../src/agent/genie";
import { genieModel } from "../src/agent/model";
import { env } from "../src/env";
import { DEFAULT_BUDGET_RUPEES } from "../src/server/services/profile";
import { judgeNaturalness } from "../src/evals/naturalness";
import type { Turn } from "../src/evals/judge";
import { startLocalServer, type LocalServer } from "./lib/local-server";

/** Turns back out of a saved transcript (USER: / tool … → ok|ERROR / GENIE:). */
function parseTranscript(text: string): Turn[] {
  const turns: Turn[] = [];
  let cur: Turn | null = null;
  let inReply = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("USER: ")) {
      cur = { user: line.slice(6), reply: "", tools: [] };
      turns.push(cur);
      inReply = false;
    } else if (cur && !inReply && /^ {2}tool /.test(line)) {
      const m = /^ {2}tool (\S+) .* → (ok|ERROR)/.exec(line);
      if (m) cur.tools.push({ name: m[1]!, input: {}, ok: m[2] === "ok" });
    } else if (cur && line.startsWith("GENIE: ")) {
      cur.reply = line.slice(7);
      inReply = true;
    } else if (cur && inReply && !line.startsWith("NATURALNESS:")) {
      cur.reply += `\n${line}`;
    }
  }
  return turns.map((t) => ({ ...t, reply: t.reply.trim() }));
}

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

interface Replay {
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  turns: string[];
}

async function judgeSaved(file: string): Promise<number> {
  const n = judgeNaturalness(parseTranscript(readFileSync(file, "utf8")));
  console.log(`${file}: ${n.ok ? "pass" : `fail: ${n.failures.join("; ")}`}`);
  return 0;
}

async function main(): Promise<number> {
  const saved = arg("judge");
  if (saved) return judgeSaved(saved);
  const file = arg("file");
  if (!file) throw new Error("--file is required");
  const replay = JSON.parse(readFileSync(file, "utf8")) as Replay;
  const model = await genieModel(env());
  let server: LocalServer | null = null;
  let base = arg("base-url")?.replace(/\/$/, "");
  if (!base) {
    server = await startLocalServer({ SIM_SPEED: "100" }, { quiet: true });
    if (!server) return 1;
    base = server.base;
  }
  const budget = replay.profile.budget ?? DEFAULT_BUDGET_RUPEES;
  const out: string[] = [];
  const log = (s: string) => {
    console.log(s);
    out.push(s);
  };
  try {
    const res = await fetch(`${base}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...replay.profile, budget }),
    });
    const { token } = (await res.json()) as { token: string };
    const mcp = await connectMcp({ url: `${base}/mcp`, token });
    const messages: UIMessage[] = [];
    const judged: Turn[] = [];
    log(`Profile: ${JSON.stringify({ ...replay.profile, budget })}\n`);
    try {
      for (const [i, text] of replay.turns.entries()) {
        messages.push({ id: `u${i}`, role: "user", parts: [{ type: "text", text }] });
        const result = await runGenieTurn({
          model,
          tools: mcp.tools,
          messages,
          profile: {
            diet: replay.profile.diet,
            allergens: replay.profile.allergens,
            city: replay.profile.city,
            budget_rupees: budget,
          },
          now: new Date(),
        });
        let reply: UIMessage | undefined;
        for await (const m of readUIMessageStream({ stream: result.toUIMessageStream() })) {
          reply = m;
        }
        const a = reply ?? { id: `a${i}`, role: "assistant" as const, parts: [] };
        messages.push({ ...a, id: a.id || `a${i}` });
        log(`USER: ${text}`);
        for (const p of a.parts) {
          if (p.type !== "dynamic-tool") continue;
          const t = p as {
            toolName: string;
            input?: unknown;
            output?: { isError?: boolean; content?: { text?: string }[] };
          };
          const status = t.output?.isError
            ? `ERROR ${(t.output.content?.[0]?.text ?? "").slice(0, 160)}`
            : "ok";
          log(`  tool ${t.toolName} ${JSON.stringify(t.input)} → ${status}`);
        }
        const replyText = a.parts
          .filter((p) => p.type === "text")
          .map((p) => (p as { text: string }).text)
          .join("\n");
        log(`GENIE: ${replyText}\n`);
        // A reply that ends early (length, content filter, error) is a bug to see, not hide.
        const finish = await result.finishReason;
        if (finish !== "stop") log(`  (model finish reason: ${finish})\n`);
        judged.push({
          user: text,
          reply: replyText,
          tools: a.parts
            .filter((p) => p.type === "dynamic-tool")
            .map((p) => {
              const t = p as { toolName: string; input?: unknown; output?: { isError?: boolean } };
              return { name: t.toolName, input: t.input, ok: !t.output?.isError };
            }),
        });
      }
      const n = judgeNaturalness(judged);
      log(`NATURALNESS: ${n.ok ? "pass" : `fail: ${n.failures.join("; ")}`}`);
    } finally {
      await mcp.client.close();
    }
  } finally {
    server?.stop();
  }
  const save = arg("out");
  if (save) writeFileSync(save, out.join("\n"));
  return 0;
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
