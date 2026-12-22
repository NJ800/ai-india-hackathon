import { describe, expect, it } from "vitest";
import { stepTimingMetadata } from "./timing";

describe("stepTimingMetadata", () => {
  const now = () => 1000;
  it("marks start on a tool call and end on its result or error", () => {
    expect(stepTimingMetadata({ type: "tool-call", toolCallId: "a" }, now)).toEqual({
      steps: { a: { start: 1000 } },
    });
    expect(stepTimingMetadata({ type: "tool-result", toolCallId: "a" }, now)).toEqual({
      steps: { a: { end: 1000 } },
    });
    expect(stepTimingMetadata({ type: "tool-error", toolCallId: "a" }, now)).toEqual({
      steps: { a: { end: 1000 } },
    });
  });
  it("sends nothing for other parts", () => {
    expect(stepTimingMetadata({ type: "text-delta" }, now)).toBeUndefined();
    expect(stepTimingMetadata({ type: "tool-input-start", toolCallId: "a" }, now)).toBeUndefined();
  });
});
