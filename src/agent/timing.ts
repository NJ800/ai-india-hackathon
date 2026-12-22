/**
 * Per-tool-call timestamps sent as UI message metadata, so the chat can show
 * how long each step took. The client deep-merges metadata chunks, so each
 * event only sends its own field. Timing only: no inputs, outputs or profile.
 */
export interface StepTimes {
  steps?: Record<string, { start?: number; end?: number }>;
}

type Part = { type: string; toolCallId?: string };

export function stepTimingMetadata(
  part: Part,
  now: () => number = Date.now,
): StepTimes | undefined {
  const id = part.toolCallId;
  if (!id) return undefined;
  if (part.type === "tool-call") return { steps: { [id]: { start: now() } } };
  if (part.type === "tool-result" || part.type === "tool-error") {
    return { steps: { [id]: { end: now() } } };
  }
  return undefined;
}
