import { describe, expect, it } from "vitest";
import { messageLanguage, replyLanguage } from "./language";

describe("messageLanguage", () => {
  it.each([
    ["kuch teekha khana hai", "hinglish"],
    ["cod karna", "hinglish"],
    ["bhook lagi hai, kuch teekha 300 tak", "hinglish"],
    ["doosra wala", "hinglish"],
    ["paneer chahiye", "hinglish"],
    ["कुछ तीखा चाहिए", "hindi"],
    ["something spicy under 300 please", "english"],
    ["place the order", "english"],
    ["Shall I add the second one", "english"],
  ] as const)("%s → %s", (t, l) => expect(messageLanguage(t)).toBe(l));

  it.each(["5", "ok", "COD", "", "₹300"])("%s gives no signal", (t) =>
    expect(messageLanguage(t)).toBeNull(),
  );
});

describe("replyLanguage", () => {
  it("follows the latest message with a signal", () => {
    expect(replyLanguage(["kuch teekha khana hai", "5"])).toBe("hinglish");
    expect(replyLanguage(["kuch teekha khana hai", "5", "COD"])).toBe("hinglish");
    expect(replyLanguage(["kuch teekha", "actually show me pizza instead"])).toBe("english");
    expect(replyLanguage(["5"])).toBe("english");
    expect(replyLanguage([])).toBe("english");
  });
});
