import { describe, expect, it } from "vitest";
import { chatErrorMessage } from "./errors";

describe("chatErrorMessage", () => {
  it("says the model is busy for provider 429/5xx, including inside a RetryError", () => {
    const busy = /AI model is busy/;
    expect(chatErrorMessage({ name: "AI_APICallError", statusCode: 429 })).toMatch(busy);
    expect(chatErrorMessage({ name: "AI_RetryError", lastError: { statusCode: 429 } })).toMatch(
      busy,
    );
    expect(chatErrorMessage({ name: "AI_APICallError", statusCode: 503 })).toMatch(busy);
    expect(chatErrorMessage({ name: "AI_RetryError", lastError: { statusCode: 503 } })).toMatch(
      /cart and orders are safe/,
    );
  });

  it("anything else gets the generic message and never echoes error text", () => {
    const generic = "Genie hit a problem. Please try again.";
    expect(chatErrorMessage(new Error("secret db url postgres://x"))).toBe(generic);
    expect(chatErrorMessage({ name: "AI_APICallError", statusCode: 400 })).toBe(generic);
    expect(chatErrorMessage("boom")).toBe(generic);
    expect(chatErrorMessage(undefined)).toBe(generic);
  });
});
