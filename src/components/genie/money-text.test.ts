import { describe, expect, it } from "vitest";
import { formatRupeesInText } from "./money-text";

describe("formatRupeesInText", () => {
  it("adds grouping and two decimals to server amounts", () => {
    expect(formatRupeesInText("Total ₹2180.9 is over ₹2,000.")).toBe(
      "Total ₹2,180.90 is over ₹2,000.",
    );
  });
  it("keeps whole rupees whole and leaves good amounts alone", () => {
    expect(formatRupeesInText("₹500 budget, ₹139.70 total")).toBe("₹500 budget, ₹139.70 total");
  });
  it("handles a space after ₹ and text without amounts", () => {
    expect(formatRupeesInText("about ₹ 1250.5")).toBe("about ₹1,250.50");
    expect(formatRupeesInText("no money here, 2 items")).toBe("no money here, 2 items");
  });
});
