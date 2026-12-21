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
