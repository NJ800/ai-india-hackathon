import { rupees } from "../api";

/**
 * Formats rupee amounts inside text shown in the UI ("₹2180.9" → "₹2,180.90").
 * Display only: server messages and model text are not changed at the source,
 * and nothing reads amounts back from this text.
 */
export function formatRupeesInText(text: string): string {
  return text.replace(/₹\s?(\d[\d,]*(?:\.\d+)?)/g, (match, digits: string) => {
    const n = Number(digits.replace(/,/g, ""));
    return Number.isFinite(n) ? rupees(n) : match;
  });
}
