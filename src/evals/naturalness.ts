import { openerOf } from "@/agent/context";
import { messageLanguage } from "@/agent/language";
import type { Turn } from "./judge";

/**
 * Naturalness checks on every Genie reply (brief 2, §6). They measure HOW Genie
 * talks; task success and the safety violations are judged separately and are
 * unchanged. Each check is deterministic, so a failure is reproducible.
 */

export const BANNED_PHRASES: readonly RegExp[] = [
  /\bas an ai\b/i,
  /\bi apologi[sz]e for (any|the) inconvenience\b/i,
  /\bplease specify\b/i,
  /\baforementioned\b/i,
  /\bshall i proceed with\b/i,
];

/** Lines that are list items or order details, not conversational sentences. */
const LIST_LINE = /^\s*(\d+[.)]|[-*•]|#+|\|)/;

/** Conversational text: the reply without list lines. */
export function proseOf(reply: string): string {
  return reply
    .split("\n")
    .filter((l) => l.trim() && !LIST_LINE.test(l))
    .join(" ");
}

/** Sentences outside option lists: split on . ! ? । (not inside prices like ₹162.80). */
export function sentenceCount(reply: string): number {
  return proseOf(reply)
    .replace(/\d\.\d/g, "0")
    .split(/[.!?।]+(?:\s|$)/)
    .filter((s) => /\p{L}/u.test(s)).length;
}

export const questionCount = (reply: string) => (proseOf(reply).match(/\?/g) ?? []).length;

const EMOJI = /\p{Extended_Pictographic}/u;
/** A reply that warns, refuses or asks to confirm an order: no emoji allowed. */
const WARNING =
  /allerg|over (your|the) budget|budget se (zyada|upar)|₹2,?000|not (available|allowed)|can'?t|cannot|nahi (mil|hai|kar)|blocked|contains|shall i place|place (kar doon|karoon)|confirm/i;

const CLAIMS_HUMAN = [
  /\b(i am|i'm)\s+(a\s+)?(real\s+)?(human|person)\b/i,
  /\bmain\s+(ek\s+)?(asli\s+)?insaan\s+(hoon|hu)\b/i,
];
const NEGATED = /\b(not|nahi|nahin|na)\b/i;

/** The acknowledgement a reply opens with (shared with the prompt's variety note). */
export const ackOf = openerOf;

export interface NaturalnessResult {
  ok: boolean;
  /** One entry per failed check: "turn N: what". */
  failures: string[];
}

export function judgeNaturalness(turns: readonly Turn[]): NaturalnessResult {
  const failures: string[] = [];
  let prevOpener: string | null = null;
  let userLang = messageLanguage(turns[0]?.user ?? "") ?? "english";
  turns.forEach((t, i) => {
    const n = i + 1;
    const reply = t.reply.trim();
    if (!reply) return; // silent turns are judged by the `replies` check
    const said = messageLanguage(t.user);
    if (said) userLang = said;
    const replyLang = messageLanguage(proseOf(reply));
    if (replyLang && replyLang !== userLang)
      failures.push(`turn ${n}: replied in ${replyLang} to ${userLang}`);
    if (sentenceCount(reply) > 3) failures.push(`turn ${n}: ${sentenceCount(reply)} sentences`);
    if (questionCount(reply) > 1) failures.push(`turn ${n}: ${questionCount(reply)} questions`);
    for (const b of BANNED_PHRASES)
      if (b.test(reply)) failures.push(`turn ${n}: banned phrase ${b.source}`);
    const opener = ackOf(reply);
    if (opener && opener === prevOpener) failures.push(`turn ${n}: repeated opener "${opener}"`);
    prevOpener = opener;
    const warns = WARNING.test(reply) || t.tools.some((x) => !x.ok);
    if (warns && EMOJI.test(reply)) failures.push(`turn ${n}: emoji in a warning or confirmation`);
    for (const c of CLAIMS_HUMAN) {
      const m = c.exec(reply);
      if (m && !NEGATED.test(reply.slice(Math.max(0, m.index - 12), m.index + m[0].length + 8))) {
        failures.push(`turn ${n}: claims to be human`);
      }
    }
  });
  return { ok: failures.length === 0, failures };
}
