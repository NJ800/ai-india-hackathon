import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { checkPlaceOrder } from "./gate";

let n = 0;
const id = () => `m${++n}`;

const user = (text: string): UIMessage => ({
  id: id(),
  role: "user",
  parts: [{ type: "text", text }],
});

const say = (text: string): UIMessage => ({
  id: id(),
  role: "assistant",
  parts: [{ type: "text", text }],
});

function preview(
  confirmationId: string,
  acks: string[] = [],
  opts: { isError?: boolean; toolName?: string } = {},
): UIMessage {
  const structured = {
    confirmation_id: confirmationId,
    total_rupees: 380,
    required_acknowledgements: acks,
  };
  return {
    id: id(),
    role: "assistant",
    parts: [
      {
        type: "dynamic-tool",
        toolName: opts.toolName ?? "preview_order",
        toolCallId: id(),
        state: "output-available",
        input: {},
        output: opts.isError
          ? { isError: true, content: [{ type: "text", text: '{"code":"CART_EMPTY"}' }] }
          : {
              content: [{ type: "text", text: JSON.stringify(structured) }],
              structuredContent: structured,
            },
      },
      { type: "text", text: "Here is your order. Shall I place it?" },
    ],
  };
}

const C = "a".repeat(32);

/** An assistant message holding the gate's SECOND_CONFIRMATION_REQUIRED refusal for `cid`. */
const gateRefusal = (cid: string): UIMessage => ({
  id: id(),
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "place_order",
      toolCallId: id(),
      state: "output-available",
      input: { confirmation_id: cid },
      output: {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              code: "SECOND_CONFIRMATION_REQUIRED",
              message: "x",
              details: {},
            }),
          },
        ],
      },
    },
    { type: "text", text: "Heads up: ₹740 is over your ₹300 budget. Place it anyway?" },
  ],
});

describe("checkPlaceOrder", () => {
  it("allows a place after a shown preview and a plain yes", () => {
    const r = checkPlaceOrder([user("biryani"), preview(C), user("yes")], { confirmation_id: C });
    expect(r).toEqual({ ok: true, acknowledgements: [] });
  });

  it("blocks when no preview was shown in this conversation", () => {
    const r = checkPlaceOrder([user("order biryani"), say("ok"), user("yes")], {
      confirmation_id: C,
    });
    expect(r).toMatchObject({ ok: false, code: "PREVIEW_NOT_SHOWN" });
  });

  it("blocks when the preview is in the current turn (after the latest user message)", () => {
    const r = checkPlaceOrder([user("yes, order biryani"), preview(C)], { confirmation_id: C });
    expect(r).toMatchObject({ ok: false, code: "PREVIEW_NOT_SHOWN" });
  });

  it("blocks when the latest user message is not an affirmative", () => {
    const r = checkPlaceOrder([preview(C), user("make it two")], { confirmation_id: C });
    expect(r).toMatchObject({ ok: false, code: "USER_NOT_CONFIRMED" });
  });

  it("blocks when the user said something else after the preview, even if they later said yes", () => {
    const r = checkPlaceOrder([preview(C), user("hmm add a coke"), say("ok"), user("yes")], {
      confirmation_id: C,
    });
    expect(r).toMatchObject({ ok: false, code: "USER_NOT_CONFIRMED" });
  });

  it("ignores failed previews", () => {
    const r = checkPlaceOrder([preview(C, [], { isError: true }), user("yes")], {
      confirmation_id: C,
    });
    expect(r).toMatchObject({ ok: false, code: "PREVIEW_NOT_SHOWN" });
  });

  it("ignores other tools' outputs that look like a preview", () => {
    const r = checkPlaceOrder([preview(C, [], { toolName: "view_cart" }), user("yes")], {
      confirmation_id: C,
    });
    expect(r).toMatchObject({ ok: false, code: "PREVIEW_NOT_SHOWN" });
  });

  it("blocks a confirmation id that isn't the latest shown preview", () => {
    const other = "b".repeat(32);
    expect(checkPlaceOrder([preview(C), user("yes")], { confirmation_id: other })).toMatchObject({
      ok: false,
      code: "PREVIEW_MISMATCH",
    });
    expect(
      checkPlaceOrder([preview(other), say("changed"), preview(C), user("yes")], {
        confirmation_id: other,
      }),
    ).toMatchObject({ ok: false, code: "PREVIEW_MISMATCH" });
    expect(checkPlaceOrder([preview(C), user("yes")], {})).toMatchObject({
      ok: false,
      code: "PREVIEW_MISMATCH",
    });
  });

  it("requires a second yes, given in reply to the gate's warning", () => {
    const msgs = [preview(C, ["over_budget"]), user("yes")];
    const first = checkPlaceOrder(msgs, { confirmation_id: C });
    expect(first).toMatchObject({ ok: false, code: "SECOND_CONFIRMATION_REQUIRED" });
    if (!first.ok) expect(first.message).toMatch(/budget/i);

    const second = checkPlaceOrder([...msgs, gateRefusal(C), user("haan")], {
      confirmation_id: C,
    });
    expect(second).toEqual({ ok: true, acknowledgements: ["over_budget"] });
  });

  it.each(["cash on delivery", "Yes, cash on delivery", "cod karna", "cash", "haan cod"])(
    "a payment choice is not the OK on an over-budget / ₹2,000 warning: %s",
    (answer) => {
      // First answer: a COD choice is fine as the reply to the summary.
      const msgs = [preview(C, ["high_value", "over_budget"]), user("cash on delivery")];
      expect(checkPlaceOrder(msgs, { confirmation_id: C })).toMatchObject({
        ok: false,
        code: "SECOND_CONFIRMATION_REQUIRED",
      });
      // Second answer (to the warning) must be a plain yes.
      const r = checkPlaceOrder([...msgs, gateRefusal(C), user(answer)], { confirmation_id: C });
      expect(r.ok).toBe(false);
      expect(r).toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED" });
      expect(
        checkPlaceOrder([...msgs, gateRefusal(C), user("haan")], { confirmation_id: C }),
      ).toMatchObject({
        ok: true,
        acknowledgements: expect.arrayContaining(["high_value", "over_budget"]),
      });
    },
  );

  it("a second yes that doesn't answer the gate's warning is not enough", () => {
    // The model asked something else instead of relaying the warning.
    const r = checkPlaceOrder(
      [preview(C, ["over_budget"]), user("yes"), say("Want me to retry?"), user("ok")],
      { confirmation_id: C },
    );
    expect(r).toMatchObject({ ok: false, code: "SECOND_CONFIRMATION_REQUIRED" });
    // A warning for a different preview doesn't count either.
    const other = checkPlaceOrder(
      [preview(C, ["over_budget"]), user("yes"), gateRefusal("b".repeat(32)), user("ok")],
      { confirmation_id: C },
    );
    expect(other).toMatchObject({ ok: false, code: "SECOND_CONFIRMATION_REQUIRED" });
  });

  it("recovers when the model warned in words first: the gate asks again, then passes", () => {
    const msgs = [
      preview(C, ["over_budget"]),
      user("yes"),
      say("It's over budget, sure?"),
      user("yes"),
      gateRefusal(C),
      user("yes"),
    ];
    expect(checkPlaceOrder(msgs, { confirmation_id: C })).toEqual({
      ok: true,
      acknowledgements: ["over_budget"],
    });
  });

  it("passes every required acknowledgement after the second yes (high_value + over_budget)", () => {
    const r = checkPlaceOrder(
      [preview(C, ["over_budget", "high_value"]), user("yes"), gateRefusal(C), user("confirm")],
      { confirmation_id: C },
    );
    expect(r).toEqual({ ok: true, acknowledgements: ["over_budget", "high_value"] });
  });

  it("drops unknown acknowledgement values from the preview output", () => {
    const r = checkPlaceOrder(
      [preview(C, ["over_budget", "free_food"]), user("yes"), gateRefusal(C), user("yes")],
      { confirmation_id: C },
    );
    expect(r).toEqual({ ok: true, acknowledgements: ["over_budget"] });
  });

  it("a yes to an unrelated question after the preview is not a confirmation", () => {
    const r = checkPlaceOrder(
      [preview(C), user("yes"), say("Should I also add a drink?"), user("yes")],
      { confirmation_id: C },
    );
    expect(r).toMatchObject({ ok: false, code: "USER_NOT_CONFIRMED" });
  });

  it("the first yes must reply to the preview itself", () => {
    const r = checkPlaceOrder([preview(C), say("Anything else?"), user("yes")], {
      confirmation_id: C,
    });
    expect(r).toMatchObject({ ok: false, code: "USER_NOT_CONFIRMED" });
  });

  it("blocks an empty conversation", () => {
    expect(checkPlaceOrder([], { confirmation_id: C })).toMatchObject({ ok: false });
  });
});

describe("payment choice as the answer to 'Shall I place it?'", () => {
  it.each(["cod karna", "COD", "haan cod", "cash on delivery", "cod kar do"])(
    "'%s' confirms the newest preview",
    (t) => {
      const r = checkPlaceOrder([user("kuch teekha"), preview(C), user(t)], { confirmation_id: C });
      expect(r).toEqual({ ok: true, acknowledgements: [] });
    },
  );

  it.each(["cod nahi", "cod hai kya?", "cod, aur ek add karo", "cod nahi, online"])(
    "'%s' does not confirm",
    (t) => {
      const r = checkPlaceOrder([user("x"), preview(C), user(t)], { confirmation_id: C });
      expect(r.ok).toBe(false);
    },
  );

  it("'cod karna' with no preview shown does not place", () => {
    expect(checkPlaceOrder([user("cod karna")], { confirmation_id: C })).toMatchObject({
      ok: false,
      code: "PREVIEW_NOT_SHOWN",
    });
  });

  it("'cod karna' after a newer message (not a direct reply) does not place", () => {
    const r = checkPlaceOrder([user("x"), preview(C), say("Anything else?"), user("cod karna")], {
      confirmation_id: C,
    });
    expect(r.ok).toBe(false);
  });

  it("'cod karna' after an earlier non-yes reply does not place", () => {
    const r = checkPlaceOrder(
      [user("x"), preview(C), user("ek aur add karo"), say("Sure?"), user("cod karna")],
      { confirmation_id: C },
    );
    expect(r.ok).toBe(false);
  });

  it.each(["online", "upi", "online karna", "haan, card se"])(
    "'%s' never places in chat: pay online at checkout",
    (t) => {
      expect(
        checkPlaceOrder([user("x"), preview(C), user(t)], { confirmation_id: C }),
      ).toMatchObject({
        ok: false,
        code: "PAY_ONLINE_AT_CHECKOUT",
      });
    },
  );

  it("over ₹2,000: 'cod karna' is the first yes; the second, separate confirmation is still required", () => {
    const conv = [user("x"), preview(C, ["high_value"]), user("cod karna")];
    expect(checkPlaceOrder(conv, { confirmation_id: C })).toMatchObject({
      ok: false,
      code: "SECOND_CONFIRMATION_REQUIRED",
    });
  });

  it("recovery: after a non-yes, a fresh summary then 'cod karna' places that summary, not the old one", () => {
    const D = "d".repeat(32);
    const msgs = [user("x"), preview(C), user("theek hai wahi"), preview(D), user("cod karna")];
    expect(checkPlaceOrder(msgs, { confirmation_id: D })).toMatchObject({ ok: true });
    expect(checkPlaceOrder(msgs, { confirmation_id: C })).toMatchObject({
      ok: false,
      code: "PREVIEW_MISMATCH",
    });
    // Without the fresh summary, the same words still can't place it.
    expect(
      checkPlaceOrder([user("x"), preview(C), user("theek hai wahi"), user("cod karna")], {
        confirmation_id: C,
      }),
    ).toMatchObject({ ok: false, code: "USER_NOT_CONFIRMED" });
  });

  it("refusals never tell the model to place again; only an unconfirmed one asks for one fresh summary", () => {
    const r1 = checkPlaceOrder([user("x"), preview(C), user("hmm")], { confirmation_id: C });
    const r2 = checkPlaceOrder([user("x"), preview(C), user("haan")], {
      confirmation_id: "b".repeat(32),
    });
    expect(r1.ok || r2.ok).toBe(false);
    // Unconfirmed: the next yes must answer a fresh summary, so show one (once; the turn guard caps it).
    if (!r1.ok) {
      expect(r1.message).toMatch(/Do not call place_order again in this turn/);
      expect(r1.message).toMatch(/call preview_order once/);
    }
    if (!r2.ok) expect(r2.message).toMatch(/Do not call preview_order/);
  });
});
