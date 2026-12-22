const GENERIC = "Genie hit a problem. Please try again.";
const BUSY =
  "Genie's AI model is busy or over its usage limit right now. Your cart and orders are safe. Please try again in a minute.";

/**
 * What the chat shows when a turn fails. Provider 429/5xx (also when wrapped in the SDK's
 * RetryError) get a clear "busy" message; anything else stays generic. Never echoes the
 * error's own text, which can contain request details.
 */
export function chatErrorMessage(err: unknown): string {
  const e = err as { statusCode?: number; lastError?: { statusCode?: number } } | undefined;
  const status = e?.statusCode ?? e?.lastError?.statusCode;
  return status === 429 || (status !== undefined && status >= 500) ? BUSY : GENERIC;
}
