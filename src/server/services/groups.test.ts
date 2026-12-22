import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { orders } from "../db/schema";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { addToCart, viewCart } from "./cart";
import type { ServiceCtx } from "./config";
import {
  createGroup,
  GROUP_TTL_MS,
  groupMenu,
  groupView,
  joinGroup,
  MAX_MEMBERS,
  parseShareToken,
  placeGroup,
  previewGroup,
  setGroupItem,
  setGroupLocked,
  shareToken,
  type Viewer,
} from "./groups";

let db: Db;
const T0 = new Date("2026-12-22T08:00:00Z").getTime(); // 13:30 IST, R001 open
const at = (ms = 0, over: Partial<ServiceCtx> = {}): ServiceCtx => ({
  now: new Date(T0 + ms),
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
  ...over,
});

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return (e as { code: string }).code;
  }
};

async function setup(owner: { diet?: "veg" | "nonveg" | "jain"; budget?: number } = {}) {
  const u = await insertUser(db, {
    diet: owner.diet ?? "veg",
    city: "Bengaluru",
    budgetPaise: (owner.budget ?? 10_000) * 100,
  });
  const g = await createGroup(db, u.id, { restaurant_id: "R001" }, at());
  const host: Viewer = { userId: u.id };
  const join = async (name: string, diet = "veg", allergens: string[] = []) => {
    const j = await joinGroup(db, { token: g.share_token, name, diet, allergens }, at());
    return { guest: j.guest } as Viewer;
  };
  return { u, g, host, join };
}

const item = (dish_id: string, quantity: number, member_id?: string) => ({
  dish_id,
  quantity,
  ...(member_id ? { member_id } : {}),
});

describe("share tokens", () => {
  it("round-trip, and any tampering is rejected", () => {
    const id = "6f1c2a8e-1b2c-4d5e-8f90-1234567890ab";
    const t = shareToken(id);
    expect(parseShareToken(t)).toBe(id);
    const [, mac] = t.split(".");
    expect(parseShareToken(`${id}.${mac!.slice(0, -1)}x`)).toBeNull();
    expect(parseShareToken(`7f1c2a8e-1b2c-4d5e-8f90-1234567890ab.${mac}`)).toBeNull();
    expect(parseShareToken(id)).toBeNull();
    expect(parseShareToken(`${t}.extra`)).toBeNull();
    expect(parseShareToken("garbage")).toBeNull();
  });
});

describe("create and join", () => {
  it("can't start a group at a closed restaurant or an unknown one", async () => {
    const u = await insertUser(db, { city: "Bengaluru" });
    const night = at(0, { now: new Date("2026-12-22T21:30:00Z"), enforceHours: true }); // 03:00 IST
    expect(await codeOf(createGroup(db, u.id, { restaurant_id: "R001" }, night))).toBe(
      "RESTAURANT_CLOSED",
    );
    expect(await codeOf(createGroup(db, u.id, { restaurant_id: "R999" }, at()))).toBe(
      "RESTAURANT_NOT_FOUND",
    );
  });

  it("refuses bad tokens, expired links, locked groups, unknown allergens and a full group", async () => {
    const { g, host, join } = await setup();
    const j = (token: string, ms = 0) =>
      joinGroup(db, { token, name: "A", diet: "veg", allergens: [] }, at(ms));
    expect(await codeOf(j("nope"))).toBe("GROUP_NOT_FOUND");
    expect(await codeOf(j(`${g.group_id}.forged`))).toBe("GROUP_NOT_FOUND");
    expect(await codeOf(j(g.share_token, GROUP_TTL_MS))).toBe("GROUP_EXPIRED");
    expect(
      await codeOf(
        joinGroup(
          db,
          { token: g.share_token, name: "A", diet: "veg", allergens: ["sesame"] },
          at(),
        ),
      ),
    ).toBe("VALIDATION_ERROR");

    await setGroupLocked(db, g.group_id, host, true);
    expect(await codeOf(j(g.share_token))).toBe("GROUP_LOCKED");
    await setGroupLocked(db, g.group_id, host, false);

    for (let i = 1; i < MAX_MEMBERS; i++) await join(`Guest ${i}`);
    expect(await codeOf(j(g.share_token))).toBe("GROUP_FULL");
  });

  it("only the host or a guest with their own secret can see the group", async () => {
    const { g, join } = await setup();
    const other = await insertUser(db, { city: "Bengaluru" });
    const a = await join("Asha");
    const [memberId] = (a as { guest: string }).guest.split(".");
    expect(await codeOf(groupView(db, g.group_id, { userId: other.id }, at()))).toBe(
      "GROUP_NOT_FOUND",
    );
    expect(await codeOf(groupView(db, g.group_id, { guest: `${memberId}.wrong` }, at()))).toBe(
      "GROUP_NOT_FOUND",
    );
    // A real guest of another group can't read this one.
    const second = await setup();
    const b = await second.join("Bo");
    expect(await codeOf(groupView(db, g.group_id, b, at()))).toBe("GROUP_NOT_FOUND");
    expect((await groupView(db, g.group_id, a, at())).me.name).toBe("Asha");
  });
});

describe("items", () => {
  it("each person's own diet and allergens apply, and the host's profile too", async () => {
    const { g, host, join } = await setup({ diet: "veg" });
    const nut = await join("Nia", "veg", ["peanut"]);
    const meat = await join("Ravi", "nonveg");
    expect(await codeOf(setGroupItem(db, g.group_id, nut, item("D0010", 1), at()))).toBe(
      "ALLERGEN_CONFLICT",
    );
    // Ravi may eat chicken, but the veg host places the order: blocked, and it says why.
    let err: { code: string; details: { blocked_by?: string } } | undefined;
    try {
      await setGroupItem(db, g.group_id, meat, item("D0002", 1), at());
    } catch (e) {
      err = e as typeof err;
    }
    expect(err?.code).toBe("DIET_CONFLICT");
    expect(err?.details.blocked_by).toBe("host");
    await setGroupItem(db, g.group_id, nut, item("D0005", 2), at());
    await setGroupItem(db, g.group_id, host, item("D0001", 1), at());

    const menu = await groupMenu(db, g.group_id, meat, at());
    const chicken = menu.dishes.find((d) => d.dish_id === "D0002")!;
    expect(chicken.allowed).toBe(false);
    expect(chicken.blocked_reasons[0]?.message).toMatch(/^Host's profile:/);
    const nutMenu = await groupMenu(db, g.group_id, nut, at());
    expect(nutMenu.dishes.find((d) => d.dish_id === "D0010")?.allowed).toBe(false);
    expect(nutMenu.dishes.find((d) => d.dish_id === "D0005")?.allowed).toBe(true);
  });

  it("one restaurant; guests change only their own lines; the host may only lower others'", async () => {
    const { g, host, join } = await setup();
    const a = await join("Asha");
    const b = await join("Bo");
    expect(await codeOf(setGroupItem(db, g.group_id, a, item("D0027", 1), at()))).toBe(
      "CART_RESTAURANT_CONFLICT",
    );
    const v = await setGroupItem(db, g.group_id, a, item("D0005", 3), at());
    const asha = v.people.find((p) => p.name === "Asha")!.member_id;
    expect(await codeOf(setGroupItem(db, g.group_id, b, item("D0005", 0, asha), at()))).toBe(
      "FORBIDDEN",
    );
    expect(await codeOf(setGroupItem(db, g.group_id, host, item("D0005", 5, asha), at()))).toBe(
      "FORBIDDEN",
    );
    const after = await setGroupItem(db, g.group_id, host, item("D0005", 1, asha), at());
    expect(after.people.find((p) => p.member_id === asha)?.items[0]?.quantity).toBe(1);
    await setGroupItem(db, g.group_id, host, item("D0005", 0, asha), at());
    expect(await codeOf(setGroupItem(db, g.group_id, a, item("D0005", 0), at()))).toBe(
      "ITEM_NOT_IN_CART",
    );
  });

  it("the whole group shares the 20-per-dish limit", async () => {
    const { g, join } = await setup();
    const a = await join("Asha");
    const b = await join("Bo");
    await setGroupItem(db, g.group_id, a, item("D0005", 15), at());
    expect(await codeOf(setGroupItem(db, g.group_id, b, item("D0005", 6), at()))).toBe(
      "QUANTITY_LIMIT",
    );
    await setGroupItem(db, g.group_id, b, item("D0005", 5), at());
  });

  it("locked: guests can't change anything, the host can still remove; expired: guests stop", async () => {
    const { g, host, join } = await setup();
    const a = await join("Asha");
    const v = await setGroupItem(db, g.group_id, a, item("D0005", 2), at());
    const asha = v.people.find((p) => p.name === "Asha")!.member_id;
    await setGroupLocked(db, g.group_id, host, true);
    expect(await codeOf(setGroupItem(db, g.group_id, a, item("D0005", 3), at()))).toBe(
      "GROUP_LOCKED",
    );
    expect(await codeOf(setGroupLocked(db, g.group_id, a, false))).toBe("FORBIDDEN");
    await setGroupItem(db, g.group_id, host, item("D0005", 0, asha), at());
    await setGroupLocked(db, g.group_id, host, false);
    expect(await codeOf(setGroupItem(db, g.group_id, a, item("D0005", 1), at(GROUP_TTL_MS)))).toBe(
      "GROUP_EXPIRED",
    );
  });

  it("per-person subtotals add up; only the host sees the share link", async () => {
    const { g, host, join } = await setup();
    const a = await join("Asha");
    await setGroupItem(db, g.group_id, a, item("D0005", 2), at()); // 2 × ₹286
    await setGroupItem(db, g.group_id, host, item("D0009", 1), at()); // ₹228
    const hv = await groupView(db, g.group_id, host, at());
    expect(hv.people.map((p) => [p.name, p.subtotal_rupees])).toEqual([
      ["Host", 228],
      ["Asha", 572],
    ]);
    expect(hv.subtotal_rupees).toBe(800);
    expect(hv.share_token).toBe(g.share_token);
    const gv = await groupView(db, g.group_id, a, at());
    expect(gv).not.toHaveProperty("share_token");
    expect(gv.people.find((p) => p.is_me)?.name).toBe("Asha");
  });
});

describe("checkout (host only, normal preview → confirm → place)", () => {
  it("guests can't preview or place; the host's preview is one cart line per dish", async () => {
    const { u, g, host, join } = await setup();
    const a = await join("Asha");
    const b = await join("Bo");
    await setGroupItem(db, g.group_id, a, item("D0005", 2), at());
    await setGroupItem(db, g.group_id, b, item("D0005", 1), at());
    await setGroupItem(db, g.group_id, b, item("D0006", 1), at());
    expect(await codeOf(previewGroup(db, g.group_id, a, {}, at()))).toBe("FORBIDDEN");
    expect(await codeOf(placeGroup(db, g.group_id, a, { confirmation_id: "x" }, at()))).toBe(
      "FORBIDDEN",
    );
    const p = await previewGroup(db, g.group_id, host, {}, at());
    expect(p.items.map((i) => [i.dish_id, i.quantity])).toEqual([
      ["D0005", 3],
      ["D0006", 1],
    ]);
    const o = await placeGroup(db, g.group_id, host, { confirmation_id: p.confirmation_id }, at());
    expect(o.status).toBe("PLACED");
    // Idempotent, and the group is closed afterwards.
    const again = await placeGroup(
      db,
      g.group_id,
      host,
      { confirmation_id: p.confirmation_id },
      at(),
    );
    expect(again.order_id).toBe(o.order_id);
    expect((await db.select().from(orders).where(eq(orders.userId, u.id))).length).toBe(1);
    expect(await codeOf(setGroupItem(db, g.group_id, a, item("D0005", 1), at()))).toBe(
      "GROUP_PLACED",
    );
    expect((await groupView(db, g.group_id, a, at())).status).toBe("placed");
  });

  it("a change after the preview → CART_CHANGED and nothing is ordered; a fresh preview works", async () => {
    const { u, g, host, join } = await setup();
    const a = await join("Asha");
    await setGroupItem(db, g.group_id, a, item("D0005", 1), at());
    const p = await previewGroup(db, g.group_id, host, {}, at());
    await setGroupItem(db, g.group_id, a, item("D0005", 2), at()); // Asha changes her mind
    expect(
      await codeOf(placeGroup(db, g.group_id, host, { confirmation_id: p.confirmation_id }, at())),
    ).toBe("CART_CHANGED");
    expect((await db.select().from(orders).where(eq(orders.userId, u.id))).length).toBe(0);
    const p2 = await previewGroup(db, g.group_id, host, {}, at());
    expect(p2.items[0]?.quantity).toBe(2);
    await placeGroup(db, g.group_id, host, { confirmation_id: p2.confirmation_id }, at());
  });

  it("never overwrites the host's own cart without replace_cart", async () => {
    const { u, g, host, join } = await setup();
    const a = await join("Asha");
    await setGroupItem(db, g.group_id, a, item("D0005", 1), at());
    await addToCart(db, u.id, { dish_id: "D0027", replace_cart: true }, at());
    expect(await codeOf(previewGroup(db, g.group_id, host, {}, at()))).toBe("CART_NOT_EMPTY");
    expect((await viewCart(db, u.id, at())).items.map((i) => i.dish_id)).toEqual(["D0027"]);
    await previewGroup(db, g.group_id, host, { replace_cart: true }, at());
    // Re-previewing what the group put there doesn't ask again.
    await previewGroup(db, g.group_id, host, {}, at());
  });

  it("over the host's budget still needs the acknowledgement", async () => {
    const { g, host, join } = await setup({ budget: 300 });
    const a = await join("Asha");
    await setGroupItem(db, g.group_id, a, item("D0005", 2), at());
    const p = await previewGroup(db, g.group_id, host, {}, at());
    expect(p.required_acknowledgements).toEqual(["over_budget"]);
    expect(
      await codeOf(placeGroup(db, g.group_id, host, { confirmation_id: p.confirmation_id }, at())),
    ).toBe("ACK_REQUIRED");
    await placeGroup(
      db,
      g.group_id,
      host,
      { confirmation_id: p.confirmation_id, acknowledgements: ["over_budget"] },
      at(),
    );
  });

  it("an empty group can't be previewed", async () => {
    const { g, host } = await setup();
    expect(await codeOf(previewGroup(db, g.group_id, host, {}, at()))).toBe("CART_EMPTY");
  });
});
