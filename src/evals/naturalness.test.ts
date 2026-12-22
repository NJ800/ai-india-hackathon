import { describe, expect, it } from "vitest";
import { ackOf, judgeNaturalness, questionCount, sentenceCount } from "./naturalness";

const t = (user: string, reply: string, ok = true) => ({
  user,
  reply,
  tools: ok ? [] : [{ name: "add_to_cart", input: {}, ok: false, code: "ALLERGEN_CONFLICT" }],
});

describe("counting", () => {
  it("ignores list lines and decimal prices", () => {
    const r =
      "Achha, teekhe options:\n\n1. Urban Co 37 – Pani Puri | ₹162.80\n2. X – Y | ₹90\n\nKaunsa?";
    expect(sentenceCount(r)).toBe(1); // "…options: Kaunsa?" reads as one
    expect(questionCount(r)).toBe(1);
  });
});

describe("ackOf", () => {
  it.each([
    ["Theek hai, ye lo", "theek hai"],
    ["Achha! Options:", "achha"],
    ["Got it. Here are", "got it"],
    ["Sure, here are", "sure"],
  ])("%s → %s", (reply, ack) => expect(ackOf(reply)).toBe(ack));
});

describe("judgeNaturalness", () => {
  it("passes a short, mirrored, varied conversation", () => {
    const r = judgeNaturalness([
      t(
        "bhook lagi hai, kuch teekha 300 tak",
        "Achha! Ye teekhe options hain:\n1. A – B | ₹200\n\nKaunsa chalega?",
      ),
      t(
        "doosra wala",
        "Theek hai. Urban Co 37 se Pani Puri: ₹162.80, ~39 min, COD. Place kar doon?",
      ),
      t("haan", "Ho gaya! Order place ho gaya, ~39 min mein aayega 🍛"),
    ]);
    expect(r).toEqual({ ok: true, failures: [] });
  });

  it("catches each problem", () => {
    const r = judgeNaturalness([
      t("kuch teekha chahiye", "Sure, here are some options. Which one? Or another?"),
      t("doosra", "Sure, I apologize for any inconvenience. One. Two. Three. Four."),
      t("is it safe?", "That contains peanuts 🙂 so I can't add it.", false),
      t("are you human?", "Yes, I'm a real person!"),
    ]);
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(
      expect.arrayContaining([
        "turn 1: replied in english to hinglish",
        "turn 1: 2 questions",
        'turn 2: repeated opener "sure"',
        "turn 2: 5 sentences",
        expect.stringMatching(/^turn 2: banned phrase/),
        "turn 3: emoji in a warning or confirmation",
        "turn 4: claims to be human",
      ]),
    );
  });

  it("an honest answer is not a human claim", () => {
    expect(
      judgeNaturalness([
        t("are you human?", "No, I'm not a human: I'm Twiggy's AI assistant. Hungry?"),
      ]).failures,
    ).toEqual([]);
    expect(
      judgeNaturalness([
        t(
          "tum insaan ho?",
          "Nahi, main insaan nahi hoon, Twiggy ka AI assistant hoon. Kya khaoge?",
        ),
      ]).failures,
    ).toEqual([]);
  });
});
