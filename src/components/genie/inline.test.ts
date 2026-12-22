import { describe, expect, it } from "vitest";
import { inlineTokens } from "./inline";

describe("inlineTokens", () => {
  it("turns list markers into bullets, keeping indentation", () => {
    expect(
      inlineTokens("*   A\n    *   B\n- C")
        .map((t) => t.text)
        .join(""),
    ).toBe("• A\n    • B\n• C");
  });
  it("splits bold and italic", () => {
    expect(inlineTokens("Try **Pani Puri** now *(₹92)*")).toEqual([
      { kind: "text", text: "Try " },
      { kind: "strong", text: "Pani Puri" },
      { kind: "text", text: " now " },
      { kind: "em", text: "(₹92)" },
    ]);
  });
  it("leaves HTML-looking text as plain text and lone asterisks alone", () => {
    expect(inlineTokens("<b>x</b> 2*3")).toEqual([{ kind: "text", text: "<b>x</b> 2*3" }]);
  });
});
