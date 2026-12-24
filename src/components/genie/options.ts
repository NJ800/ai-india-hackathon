/**
 * Tappable choices and follow-up chips for Genie replies (redesign v3).
 * Pure and display-only: a choice sends "Option N", which the server-side pick
 * resolver (src/agent/context.ts) maps to the exact dish; the gate still decides.
 */

export interface ReplyOption {
  n: number;
  label: string;
  /** The words sent when tapped. "Option" is a pick filler the resolver accepts. */
  send: string;
}

const LINE = /^\s*(?:\*\*)?(\d{1,2})[.)](?:\*\*)?\s+(.+)$/;
const MAX_OPTIONS = 6;

/** Numbered lines in a reply ("1. Chaat Hub 1 – Pani Puri | ₹120"), when there are at least two. */
export function replyOptions(text: string): ReplyOption[] {
  const out: ReplyOption[] = [];
  for (const line of text.split("\n")) {
    const m = LINE.exec(line);
    if (!m) continue;
    const n = Number(m[1]);
    out.push({ n, label: m[2]!.replace(/\*\*/g, "").trim(), send: `Option ${n}` });
    if (out.length === MAX_OPTIONS) break;
  }
  return out.length >= 2 ? out : [];
}

/** Next-step chips. They fill the box; the person still sends. Nothing when nothing fits. */
export function followUps(turn: {
  openPreview: boolean;
  placed: boolean;
  listed: boolean;
}): string[] {
  if (turn.openPreview) return ["Make it two", "Something less spicy", "Show other options"];
  if (turn.placed) return ["Where is my order?", "Order something else"];
  if (turn.listed) return ["Show cheaper ones", "Only ones that arrive in 30 min"];
  return [];
}
