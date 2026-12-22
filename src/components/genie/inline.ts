/**
 * The tiny bit of Markdown models use in chat: "* " / "- " bullets, **bold**
 * and *italic*. Returns plain tokens that React renders as text, so model
 * output can never inject HTML.
 */
export type Token = { kind: "text" | "strong" | "em"; text: string };

export function inlineTokens(text: string): Token[] {
  const bulleted = text.replace(/^(\s*)[*-]\s+/gm, "$1• ");
  const out: Token[] = [];
  for (const s of bulleted.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g)) {
    if (!s) continue;
    if (s.length > 4 && s.startsWith("**") && s.endsWith("**")) {
      out.push({ kind: "strong", text: s.slice(2, -2) });
    } else if (s.length > 2 && s.startsWith("*") && s.endsWith("*")) {
      out.push({ kind: "em", text: s.slice(1, -1) });
    } else {
      out.push({ kind: "text", text: s });
    }
  }
  return out;
}
