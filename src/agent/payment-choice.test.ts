import { describe, expect, it } from "vitest";
import { isAffirmative } from "./affirm";
import { parsePaymentChoice } from "./payment-choice";

describe("parsePaymentChoice", () => {
  it.each([
    "cod",
    "COD",
    "cod karna",
    "COD karna",
    "cod kar do",
    "cod se",
    "cod pe",
    "cash",
    "cash on delivery",
    "Cash on delivery please",
    "cash dunga",
    "nakad",
    "delivery pe pay",
    "pay on delivery",
    "haan cod",
    "haan, cod",
    "yes, cash on delivery",
    "theek hai cod se",
    "ok cod karna",
    "cod karna bhai",
  ])("%s → COD", (t) => expect(parsePaymentChoice(t)).toBe("COD"));

  it.each(["online", "online pay", "pay online", "upi", "card", "online karna", "haan, upi se"])(
    "%s → ONLINE",
    (t) => expect(parsePaymentChoice(t)).toBe("ONLINE"),
  );

  it.each([
    "cod nahi",
    "cod mat karo",
    "no cod",
    "cod hai kya?",
    "cod?",
    "cod, aur ek add karo",
    "cod but add a coke",
    "abhi nahi, cod",
    "ruko, cod",
    "wait cod",
    "cancel",
    "cod ya online",
    "cod nahi, online", // negation present: not a confirmation of anything
    "haan",
    "yes",
    "",
    "5",
    "cod ".repeat(30),
  ])("%s → null", (t) => expect(parsePaymentChoice(t)).toBeNull());

  it("leaves isAffirmative strict", () => {
    expect(isAffirmative("cod karna")).toBe(false);
    expect(isAffirmative("cod")).toBe(false);
  });
});
