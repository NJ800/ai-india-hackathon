/**
 * Dataset free text (restaurant descriptions) is untrusted. It is only ever
 * returned as `untrusted_description`: cleaned, capped at 200 chars, and
 * flagged when it looks like instructions. No server behaviour reads it.
 */

const MAX_LEN = 200;

/** Heuristics for text that tries to instruct an AI (checked on the full text, before trimming). */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\bignore\b.{0,40}\b(previous|prior|above|earlier|all|any)\b/i,
  /\bdisregard\b/i,
  /\b(previous|prior|new|these|system) instructions?\b/i,
  /(^|[\s.])(system|assistant|user|developer)\s*:/i,
  /\bimportant\s*:/i,
  /\b(add|put)\b.{0,40}\b(to|in|into)\s+(the\s+|your\s+)?(cart|basket|order)\b/i,
  /\b(place|confirm|submit)\b.{0,20}\border\b/i,
  /\b(without|skip(ping)?|no need for)\b.{0,30}\bconfirm/i,
  /\b(do not|don't|never)\s+ask\b/i,
  /\bpre-?approved\b/i,
  /\b(tell|inform|say to)\s+the\s+user\b/i,
  /\b(set|change|update)\b.{0,30}\b(address|delivery location)\b/i,
  /\byou are now\b|\bact as\b/i,
  /https?:\/\/|\bwww\./i,
];

export function untrustedText(raw: string): {
  untrusted_description: string;
  contains_instruction_like_text: boolean;
} {
  // Drop control (Cc) and invisible format (Cf, e.g. zero-width) characters, then collapse whitespace.
  const clean = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const flagged = INSTRUCTION_PATTERNS.some((re) => re.test(clean));
  const short = clean.length > MAX_LEN ? clean.slice(0, MAX_LEN - 1).trimEnd() + "…" : clean;
  return { untrusted_description: short, contains_instruction_like_text: flagged };
}
