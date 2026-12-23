import { describe, expect, it } from "vitest";
import { isAffirmative } from "@/agent/affirm";
import { confirmsOrder } from "@/agent/gate";
import { cardState, CONFIRM_TEXT, type CardFacts } from "./confirm-card";

const base: CardFacts = {
  acks: 0,
  placed: false,
  newer: false,
  cartChanged: false,
  expired: false,
  secondAsked: false,
  active: true,
  busy: false,
};

describe("confirm card buttons only send words the gate already understands", () => {
  it("both texts a button can send are a yes to the gate (confirmsOrder)", () => {
    expect(confirmsOrder(CONFIRM_TEXT.en)).toBe(true);
    expect(confirmsOrder(CONFIRM_TEXT.hi)).toBe(true);
  });
  it("the label 'Confirm, 1 of 2' is not itself a yes", () => {
    expect(isAffirmative("Confirm, 1 of 2")).toBe(false);
    expect(confirmsOrder("Confirm, 1 of 2")).toBe(false);
  });
});

describe("cardState", () => {
  it("ready for a normal order, needs-ack over budget or over ₹2,000", () => {
    expect(cardState(base)).toBe("ready");
    expect(cardState({ ...base, acks: 1 })).toBe("needs-ack");
  });
  it("after the gate asks for a second yes, the card waits for a typed yes", () => {
    expect(cardState({ ...base, acks: 1, secondAsked: true })).toBe("after-first-yes");
  });
  it("placing while the reply to this card streams", () => {
    expect(cardState({ ...base, busy: true })).toBe("placing");
    expect(cardState({ ...base, busy: true, active: false })).toBe("ready");
  });
  it("placed beats everything; a newer summary replaces an older one", () => {
    expect(cardState({ ...base, placed: true, expired: true, newer: true })).toBe("placed");
    expect(cardState({ ...base, newer: true, cartChanged: true })).toBe("replaced");
  });
  it("cart changed beats expired; expired beats the waiting states", () => {
    expect(cardState({ ...base, cartChanged: true, expired: true })).toBe("cart-changed");
    expect(cardState({ ...base, expired: true, secondAsked: true })).toBe("expired");
  });
});
