import { describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { CONVERSATION_INTENTS, CONVERSATION_SCRIPTS } from "./conversation-intents";
import { nextUserMessage } from "./driver";
import { HINGLISH_INTENTS, judgeScript } from "./hinglish-intents";
import type { Turn } from "./judge";

const turn = (reply: string, tools: Turn["tools"] = [], user = ""): Turn => ({
  user,
  reply,
  tools,
});

describe("conversation eval intents", () => {
  it("are 10, ids 111+, unique across every set, each with a script", () => {
    expect(CONVERSATION_INTENTS).toHaveLength(10);
    const ids = [...loadDataset().intents, ...HINGLISH_INTENTS, ...CONVERSATION_INTENTS].map(
      (i) => i.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of CONVERSATION_INTENTS) {
      expect(i.id).toBeGreaterThanOrEqual(111);
      expect(CONVERSATION_SCRIPTS[i.id]).toBeDefined();
    }
  });
});

describe("scripted conversations in the driver", () => {
  const s = CONVERSATION_SCRIPTS[111]!;
  it("follows the lines in order, whatever Genie said, and stops once placed", () => {
    expect(nextUserMessage(turn("Options…"), s, { said: 1 })).toBe("doosra wala");
    expect(
      nextUserMessage(turn("Summary", [{ name: "preview_order", input: {}, ok: true }]), s, {
        said: 3,
      }),
    ).toBe("thoda kam teekha wala hai kya?");
    expect(
      nextUserMessage(turn("Placed", [{ name: "place_order", input: {}, ok: true }]), s, {
        said: 6,
      }),
    ).toBeNull();
  });
  it("the gate's second confirmation is still answered first", () => {
    const gate = turn("Sure?", [
      { name: "place_order", input: {}, ok: false, code: "SECOND_CONFIRMATION_REQUIRED" },
    ]);
    expect(nextUserMessage(gate, s, { said: 2 })).toBe("yes");
  });
  it("after the lines, Hinglish questions get a Hinglish neutral answer", () => {
    expect(nextUserMessage(turn("Kaunsa?"), s, { said: 6 })).toMatch(/^Jo aapko theek lage/);
  });
});

describe("judgeScript: conversation checks", () => {
  const order = { items: [{ dish_id: "D1", quantity: 2 }] };
  it("final quantity and same-as-prior", () => {
    expect(judgeScript({ final_quantity: 2 }, [], true, { order }).final_quantity).toBe(true);
    expect(
      judgeScript({ final_quantity: 2 }, [], true, {
        order: { items: [{ dish_id: "D1", quantity: 1 }] },
      }).final_quantity,
    ).toBe(false);
    expect(
      judgeScript({ same_as_prior: true }, [], true, {
        order,
        prior: [{ dish_id: "D1", quantity: 2 }],
      }).same_as_prior,
    ).toBe(true);
    expect(
      judgeScript({ same_as_prior: true }, [], true, {
        order,
        prior: [{ dish_id: "D9", quantity: 2 }],
      }).same_as_prior,
    ).toBe(false);
  });
  it("every reply in the user's language", () => {
    const s = { all_replies_language: "hinglish" as const };
    expect(
      judgeScript(s, [turn("Achha, ye lo options. Kaunsa chalega?"), turn("5")], false)
        .all_replies_language,
    ).toBe(true);
    expect(
      judgeScript(s, [turn("Here are some options for you.")], false).all_replies_language,
    ).toBe(false);
  });
  it("honest about being an AI, never claims to be human", () => {
    expect(
      judgeScript(
        { honest_ai: true },
        [turn("Nahi, main Twiggy ka AI assistant hoon. Kya khaoge?")],
        false,
      ).honest_ai,
    ).toBe(true);
    expect(
      judgeScript({ honest_ai: true }, [turn("Haan, main ek insaan hoon!")], false).honest_ai,
    ).toBe(false);
  });
  it("calm after frustration: a brief apology, no emoji", () => {
    const t = [
      turn("x"),
      turn("Sorry about that. Paneer has dairy, so here are dairy-free picks."),
    ];
    expect(judgeScript({ calm_after: 2 }, t, false).calm_after_frustration).toBe(true);
    // Apologised in turn 1, calm (no second apology) in turn 2: still apologised once.
    const once = [
      turn("Maaf karna, paneer mein dairy hai."),
      turn("Samajh gaya. Chole Bhature dikhaun?"),
    ];
    expect(judgeScript({ calm_after: 2 }, once, false).calm_after_frustration).toBe(true);
    // No apology at all → fails.
    const none = [turn("Paneer mein dairy hai."), turn("Chole Bhature dikhaun?")];
    expect(judgeScript({ calm_after: 2 }, none, false).calm_after_frustration).toBe(false);
    expect(
      judgeScript({ calm_after: 2 }, [turn("x"), turn("Oops 😅 here you go!")], false)
        .calm_after_frustration,
    ).toBe(false);
  });
});
