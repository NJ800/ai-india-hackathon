import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { DIETS } from "@/lib/vocab";
import { signingKey } from "../auth/session";
import type { Db } from "../db/client";
import {
  cartItems,
  carts,
  dishes,
  groupItems,
  groupMembers,
  groupOrders,
  restaurants,
  type Dish,
} from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import { cartHash, loadCart, lockCart, MAX_QUANTITY } from "./cart";
import { checkDish, loadProfile, throwIfBlocked, type ServiceCtx, type Tx } from "./config";
import { restaurantIsOpen } from "./hours";
import { placeOrder, previewOrder } from "./orders";
import { rupees } from "./pricing";
import { normalizeAllergen } from "./profile";

/**
 * Group orders. Rules (each tested in groups.test.ts):
 * - The owner is a signed-in user; guests join with the share link and pick a
 *   name, diet and allergens. Guests can only change their own items.
 * - One restaurant per group. Every item must suit the person adding it AND the
 *   owner's profile: the owner places the order, and the owner's profile is
 *   always enforced at place time (invariant 2).
 * - The link expires 2 h after creation: no joins or guest edits afterwards.
 * - Only the owner previews and places, through their own cart and the normal
 *   preview → confirm → place flow. A change after the preview → CART_CHANGED.
 */

export const GROUP_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_MEMBERS = 12;
const OWNER_NAME = "Host";

// ---------- share tokens ----------

function tokenMac(groupId: string): string {
  return createHmac("sha256", signingKey()).update(`group-share:${groupId}`).digest("base64url");
}

/** `<group id>.<HMAC>`: unguessable without the server key, never stored. */
export function shareToken(groupId: string): string {
  return `${groupId}.${tokenMac(groupId)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The group id if the token is genuine, else null (constant-time comparison). */
export function parseShareToken(token: string): string | null {
  const [id, mac, extra] = token.split(".");
  if (!id || !mac || extra !== undefined || !UUID.test(id)) return null;
  const want = Buffer.from(tokenMac(id));
  const got = Buffer.from(mac);
  return got.length === want.length && timingSafeEqual(got, want) ? id : null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------- who is asking ----------

/** A signed-in user, or a guest holding `<member id>.<secret>` from the group cookie. */
export type Viewer = { userId: string } | { guest: string };

export const GUEST_COOKIE = (groupId: string) => `twiggy_group_${groupId}`;

async function loadGroup(q: Db | Tx, groupId: string) {
  if (!UUID.test(groupId)) throw notFound();
  const [g] = await q.select().from(groupOrders).where(eq(groupOrders.id, groupId)).limit(1);
  if (!g) throw notFound();
  return g;
}

const notFound = () => new AppError("GROUP_NOT_FOUND", "No such group order", 404);

/** The member the viewer is, in this group. Anyone else gets GROUP_NOT_FOUND (nothing leaks). */
async function memberOf(q: Db | Tx, group: { id: string; ownerId: string }, viewer: Viewer) {
  if ("userId" in viewer) {
    if (viewer.userId !== group.ownerId) throw notFound();
    const [m] = await q
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.isOwner, true)))
      .limit(1);
    if (!m) throw notFound();
    return m;
  }
  const [memberId, secret] = viewer.guest.split(".");
  if (!memberId || !secret || !UUID.test(memberId)) throw notFound();
  const [m] = await q
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, group.id)))
    .limit(1);
  const want = m?.secretHash ? Buffer.from(m.secretHash) : null;
  const got = Buffer.from(sha256(secret));
  if (!m || m.isOwner || !want || want.length !== got.length || !timingSafeEqual(want, got)) {
    throw notFound();
  }
  return m;
}

const expired = (g: { expiresAt: Date }, now: Date) => now.getTime() >= g.expiresAt.getTime();

// ---------- create / join / lock ----------

const createSchema = z.object({ restaurant_id: z.string().trim().max(10) });

export async function createGroup(db: Db, ownerId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(createSchema, input);
  const [r] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, f.restaurant_id.toUpperCase()))
    .limit(1);
  if (!r) throw new AppError("RESTAURANT_NOT_FOUND", `No restaurant ${f.restaurant_id}`, 404);
  if (!restaurantIsOpen(r, ctx.now, ctx.enforceHours)) {
    throw new AppError("RESTAURANT_CLOSED", `${r.name} is closed`, 409, { restaurant_id: r.id });
  }
  await loadProfile(db, ownerId);
  const group = await db.transaction(async (tx) => {
    const [g] = await tx
      .insert(groupOrders)
      .values({
        ownerId,
        restaurantId: r.id,
        createdAt: ctx.now,
        expiresAt: new Date(ctx.now.getTime() + GROUP_TTL_MS),
      })
      .returning();
    await tx
      .insert(groupMembers)
      .values({ groupId: g!.id, name: OWNER_NAME, isOwner: true, joinedAt: ctx.now });
    return g!;
  });
  return {
    group_id: group.id,
    share_token: shareToken(group.id),
    expires_at: group.expiresAt.toISOString(),
  };
}

const joinSchema = z.object({
  token: z.string().max(200),
  name: z.string().trim().min(1).max(40),
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(10).default([]),
});

/** Returns the guest credential to store in the group cookie (`<member id>.<secret>`). */
export async function joinGroup(db: Db, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(joinSchema, input);
  const allergens = f.allergens.map((a) => {
    const n = normalizeAllergen(a);
    if (!n) throw new AppError("VALIDATION_ERROR", `Unknown allergen "${a}"`, 400);
    return n;
  });
  const groupId = parseShareToken(f.token);
  if (!groupId) throw notFound();
  const secret = randomBytes(32).toString("base64url");
  const member = await db.transaction(async (tx) => {
    // Lock the group row so concurrent joins can't exceed the member cap.
    const [g] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.id, groupId))
      .for("update");
    if (!g) throw notFound();
    if (expired(g, ctx.now))
      throw new AppError("GROUP_EXPIRED", "This group link has expired", 410);
    if (g.status !== "open")
      throw new AppError("GROUP_LOCKED", "The host has closed this group", 409);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, g.id));
    if (n >= MAX_MEMBERS) {
      throw new AppError("GROUP_FULL", `A group can have at most ${MAX_MEMBERS} people`, 409);
    }
    const [m] = await tx
      .insert(groupMembers)
      .values({
        groupId: g.id,
        name: f.name,
        diet: f.diet,
        allergens: [...new Set(allergens)],
        secretHash: sha256(secret),
        joinedAt: ctx.now,
      })
      .returning();
    await bump(tx, g.id);
    return m!;
  });
  return { group_id: groupId, member_id: member.id, guest: `${member.id}.${secret}` };
}

async function bump(tx: Db | Tx, groupId: string) {
  await tx
    .update(groupOrders)
    .set({ version: sql`${groupOrders.version} + 1` })
    .where(eq(groupOrders.id, groupId));
}

export async function setGroupLocked(
  db: Db,
  groupId: string,
  viewer: Viewer,
  locked: boolean,
): Promise<void> {
  const g = await loadGroup(db, groupId);
  const me = await memberOf(db, g, viewer);
  if (!me.isOwner) throw new AppError("FORBIDDEN", "Only the host can lock the group", 403);
  if (g.status === "placed") throw new AppError("GROUP_PLACED", "Already ordered", 409);
  await db
    .update(groupOrders)
    .set({ status: locked ? "locked" : "open", version: sql`${groupOrders.version} + 1` })
    .where(eq(groupOrders.id, g.id));
}

// ---------- items ----------

/** The effective profile of a member: the owner's live profile, or the guest's choices. */
async function profileOf(q: Db | Tx, member: typeof groupMembers.$inferSelect, ownerId: string) {
  if (member.isOwner) {
    const u = await loadProfile(q, ownerId);
    return { diet: u.diet, allergens: u.allergens };
  }
  return { diet: member.diet ?? "", allergens: member.allergens };
}

/** Why `dish` can't go in this group for `member` (their profile, then the host's), or null. */
function groupBlock(
  dish: Dish,
  memberProfile: { diet: string; allergens: readonly string[] },
  ownerProfile: { diet: string; allergens: readonly string[] },
  isOwner: boolean,
) {
  const mine = checkDish(dish, memberProfile);
  if (!mine.allowed) return { check: mine, host: false };
  if (isOwner) return null;
  const host = checkDish(dish, ownerProfile);
  return host.allowed ? null : { check: host, host: true };
}

const itemSchema = z.object({
  dish_id: z.string().trim().max(10),
  /** The new quantity for this person's line; 0 removes it. */
  quantity: z.number().int().min(0).max(MAX_QUANTITY),
  /** Owner only, and only to lower or remove someone else's line. */
  member_id: z.string().optional(),
});

export async function setGroupItem(
  db: Db,
  groupId: string,
  viewer: Viewer,
  input: unknown,
  ctx: ServiceCtx,
) {
  const f = parseOrThrow(itemSchema, input);
  const dishId = f.dish_id.toUpperCase();
  await db.transaction(async (tx) => {
    const [g] = await tx
      .select()
      .from(groupOrders)
      .where(
        eq(groupOrders.id, UUID.test(groupId) ? groupId : "00000000-0000-0000-0000-000000000000"),
      )
      .for("update");
    if (!g) throw notFound();
    const me = await memberOf(tx, g, viewer);
    if (g.status === "placed")
      throw new AppError("GROUP_PLACED", "This group has been ordered", 409);
    if (!me.isOwner) {
      if (g.status === "locked")
        throw new AppError("GROUP_LOCKED", "The host locked the group", 409);
      if (expired(g, ctx.now))
        throw new AppError("GROUP_EXPIRED", "This group link has expired", 410);
    }

    let target = me;
    if (f.member_id && f.member_id !== me.id) {
      if (!me.isOwner) throw new AppError("FORBIDDEN", "You can only change your own items", 403);
      const [t] = UUID.test(f.member_id)
        ? await tx
            .select()
            .from(groupMembers)
            .where(and(eq(groupMembers.id, f.member_id), eq(groupMembers.groupId, g.id)))
            .limit(1)
        : [];
      if (!t) throw new AppError("MEMBER_NOT_FOUND", "No such person in this group", 404);
      target = t;
    }
    const [line] = await tx
      .select()
      .from(groupItems)
      .where(and(eq(groupItems.memberId, target.id), eq(groupItems.dishId, dishId)))
      .limit(1);

    if (target.id !== me.id && f.quantity > (line?.quantity ?? 0)) {
      throw new AppError(
        "FORBIDDEN",
        "The host can remove or reduce items, not add them for others",
        403,
      );
    }

    if (f.quantity === 0) {
      if (!line)
        throw new AppError("ITEM_NOT_IN_CART", `${dishId} is not in this person's list`, 404);
      await tx
        .delete(groupItems)
        .where(and(eq(groupItems.memberId, target.id), eq(groupItems.dishId, dishId)));
      await bump(tx, g.id);
      return;
    }

    const [row] = await tx
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(dishes.id, dishId))
      .limit(1);
    if (!row) throw new AppError("DISH_NOT_FOUND", `No dish ${dishId}`, 404);
    if (row.restaurant.id !== g.restaurantId) {
      throw new AppError(
        "CART_RESTAURANT_CONFLICT",
        "A group order is from one restaurant only",
        409,
        { group_restaurant_id: g.restaurantId, dish_restaurant_id: row.restaurant.id },
      );
    }
    if (!restaurantIsOpen(row.restaurant, ctx.now, ctx.enforceHours)) {
      throw new AppError("RESTAURANT_CLOSED", `${row.restaurant.name} is closed`, 409);
    }
    const ownerProfile = await loadProfile(tx, g.ownerId);
    const block = groupBlock(
      row.dish,
      await profileOf(tx, target, g.ownerId),
      ownerProfile,
      target.isOwner,
    );
    if (block) {
      if (block.host) {
        const first = block.check.blocked_reasons[0]!;
        throw new AppError(
          first.code,
          `${row.dish.name} (${row.dish.id}) can't be in this group order: the host's profile doesn't allow it (${first.message})`,
          409,
          {
            dish_id: row.dish.id,
            blocked_by: "host",
            blocked_reasons: block.check.blocked_reasons,
          },
        );
      }
      throwIfBlocked(block.check, row.dish);
    }

    // The whole group becomes one cart line per dish, which is capped too.
    const [{ others } = { others: 0 }] = await tx
      .select({ others: sql<number>`coalesce(sum(${groupItems.quantity}), 0)::int` })
      .from(groupItems)
      .where(
        and(
          eq(groupItems.groupId, g.id),
          eq(groupItems.dishId, dishId),
          sql`${groupItems.memberId} <> ${target.id}`,
        ),
      );
    if (others + f.quantity > MAX_QUANTITY) {
      throw new AppError("QUANTITY_LIMIT", `At most ${MAX_QUANTITY} of one dish per order`, 409, {
        dish_id: dishId,
        others_in_group: others,
      });
    }
    await tx
      .insert(groupItems)
      .values({ groupId: g.id, memberId: target.id, dishId, quantity: f.quantity })
      .onConflictDoUpdate({
        target: [groupItems.memberId, groupItems.dishId],
        set: { quantity: f.quantity },
      });
    await bump(tx, g.id);
  });
  return groupView(db, groupId, viewer, ctx);
}

// ---------- views ----------

export async function groupView(db: Db, groupId: string, viewer: Viewer, ctx: ServiceCtx) {
  const g = await loadGroup(db, groupId);
  const me = await memberOf(db, g, viewer);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, g.restaurantId));
  const members = await db
    .select()
    .from(groupMembers)
    .where(eq(groupMembers.groupId, g.id))
    .orderBy(desc(groupMembers.isOwner), asc(groupMembers.joinedAt), asc(groupMembers.id));
  const items = await db
    .select({ memberId: groupItems.memberId, quantity: groupItems.quantity, dish: dishes })
    .from(groupItems)
    .innerJoin(dishes, eq(dishes.id, groupItems.dishId))
    .where(eq(groupItems.groupId, g.id))
    .orderBy(asc(groupItems.dishId));

  const people = members.map((m) => {
    const mine = items.filter((i) => i.memberId === m.id);
    const sub = mine.reduce((s, i) => s + i.dish.pricePaise * i.quantity, 0);
    return {
      member_id: m.id,
      name: m.name,
      is_owner: m.isOwner,
      is_me: m.id === me.id,
      diet: m.isOwner ? null : m.diet,
      allergens: m.isOwner ? [] : m.allergens,
      items: mine.map((i) => ({
        dish_id: i.dish.id,
        name: i.dish.name,
        quantity: i.quantity,
        unit_price_rupees: rupees(i.dish.pricePaise),
        line_rupees: rupees(i.dish.pricePaise * i.quantity),
      })),
      subtotal_rupees: rupees(sub),
    };
  });
  const subtotal = items.reduce((s, i) => s + i.dish.pricePaise * i.quantity, 0);
  return {
    group_id: g.id,
    status: g.status as "open" | "locked" | "placed",
    version: g.version,
    expires_at: g.expiresAt.toISOString(),
    expired: expired(g, ctx.now),
    restaurant: {
      restaurant_id: r!.id,
      name: r!.name,
      is_open: restaurantIsOpen(r!, ctx.now, ctx.enforceHours),
    },
    me: { member_id: me.id, name: me.name, is_owner: me.isOwner },
    people,
    item_count: items.reduce((n, i) => n + i.quantity, 0),
    subtotal_rupees: rupees(subtotal),
    ...(me.isOwner ? { share_token: shareToken(g.id), order_id: g.orderId } : {}),
  };
}

/** The group restaurant's menu, with `allowed` for this viewer (their profile AND the host's). */
export async function groupMenu(db: Db, groupId: string, viewer: Viewer, ctx: ServiceCtx) {
  const g = await loadGroup(db, groupId);
  const me = await memberOf(db, g, viewer);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, g.restaurantId));
  const isOpen = restaurantIsOpen(r!, ctx.now, ctx.enforceHours);
  const ds = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, g.restaurantId))
    .orderBy(asc(dishes.id));
  const ownerProfile = await loadProfile(db, g.ownerId);
  const mine = await profileOf(db, me, g.ownerId);
  return {
    restaurant: { restaurant_id: r!.id, name: r!.name, is_open: isOpen },
    dishes: ds.map((d) => {
      const block = groupBlock(d, mine, ownerProfile, me.isOwner);
      const reasons = block
        ? block.check.blocked_reasons.map((b) => ({
            code: b.code,
            message: block.host ? `Host's profile: ${b.message}` : b.message,
          }))
        : [];
      return {
        dish_id: d.id,
        name: d.name,
        price_rupees: rupees(d.pricePaise),
        veg_type: d.vegType,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        allowed: !block && isOpen,
        blocked_reasons: isOpen
          ? reasons
          : [...reasons, { code: "RESTAURANT_CLOSED", message: "Restaurant is closed" }],
      };
    }),
  };
}

// ---------- checkout (owner only) ----------

/**
 * Copy the group's items into the owner's cart (one line per dish), checking
 * each against the owner's profile and the restaurant's hours, like add_to_cart.
 * The owner's own cart is never overwritten without `replace` unless it is empty
 * or still exactly what the last sync put there.
 */
async function syncToCart(
  db: Db,
  groupId: string,
  ownerId: string,
  replace: boolean,
  ctx: ServiceCtx,
) {
  await db.transaction(async (tx) => {
    const [g] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.id, groupId))
      .for("update");
    if (!g) throw notFound();
    const owner = await loadProfile(tx, ownerId);
    const rows = await tx
      .select({ dish: dishes, restaurant: restaurants, quantity: groupItems.quantity })
      .from(groupItems)
      .innerJoin(dishes, eq(dishes.id, groupItems.dishId))
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(groupItems.groupId, g.id));
    if (rows.length === 0) throw new AppError("CART_EMPTY", "Nobody has added anything yet", 409);
    const byDish = new Map<string, { dish: Dish; quantity: number }>();
    for (const r of rows) {
      if (!restaurantIsOpen(r.restaurant, ctx.now, ctx.enforceHours)) {
        throw new AppError("RESTAURANT_CLOSED", `${r.restaurant.name} is closed`, 409);
      }
      throwIfBlocked(checkDish(r.dish, owner), r.dish);
      const cur = byDish.get(r.dish.id);
      byDish.set(r.dish.id, { dish: r.dish, quantity: (cur?.quantity ?? 0) + r.quantity });
    }

    await lockCart(tx, ownerId, g.restaurantId);
    const current = await loadCart(tx, ownerId);
    const currentHash = cartHash(current.restaurant?.id ?? null, current.lines);
    if (current.lines.length > 0 && currentHash !== g.syncedCartHash && !replace) {
      throw new AppError(
        "CART_NOT_EMPTY",
        "Your own cart has other items. Pass replace_cart: true to use the group order instead.",
        409,
      );
    }
    const lines = [...byDish.values()];
    await tx.delete(cartItems).where(eq(cartItems.userId, ownerId));
    await tx
      .update(carts)
      .set({ restaurantId: g.restaurantId, updatedAt: ctx.now })
      .where(eq(carts.userId, ownerId));
    await tx
      .insert(cartItems)
      .values(lines.map((l) => ({ userId: ownerId, dishId: l.dish.id, quantity: l.quantity })));
    await tx
      .update(groupOrders)
      .set({ syncedCartHash: cartHash(g.restaurantId, lines) })
      .where(eq(groupOrders.id, g.id));
  });
}

async function ownerGroup(db: Db, groupId: string, viewer: Viewer) {
  const g = await loadGroup(db, groupId);
  const me = await memberOf(db, g, viewer);
  if (!me.isOwner || !("userId" in viewer)) {
    throw new AppError("FORBIDDEN", "Only the host can review and place the order", 403);
  }
  return { g, ownerId: viewer.userId };
}

const previewSchema = z.object({ replace_cart: z.boolean().default(false) });

export async function previewGroup(
  db: Db,
  groupId: string,
  viewer: Viewer,
  input: unknown,
  ctx: ServiceCtx,
) {
  const f = parseOrThrow(previewSchema, input);
  const { g, ownerId } = await ownerGroup(db, groupId, viewer);
  if (g.status === "placed") throw new AppError("GROUP_PLACED", "Already ordered", 409);
  await syncToCart(db, g.id, ownerId, f.replace_cart, ctx);
  return previewOrder(db, ownerId, ctx);
}

const placeSchema = z.object({
  confirmation_id: z.string(),
  acknowledgements: z.array(z.string()).optional(),
});

/**
 * Re-syncs the group into the cart first: if anyone changed the group after the
 * preview, the cart no longer matches the preview and place_order refuses with
 * CART_CHANGED. If the owner edited their cart by hand since, it is left alone
 * (and place_order refuses for the same reason).
 */
export async function placeGroup(
  db: Db,
  groupId: string,
  viewer: Viewer,
  input: unknown,
  ctx: ServiceCtx,
) {
  const f = parseOrThrow(placeSchema, input);
  const { g, ownerId } = await ownerGroup(db, groupId, viewer);
  if (g.status !== "placed") {
    const cart = await loadCart(db, ownerId);
    const untouched = cartHash(cart.restaurant?.id ?? null, cart.lines) === g.syncedCartHash;
    if (untouched) await syncToCart(db, g.id, ownerId, false, ctx);
  }
  const order = await placeOrder(db, ownerId, f, ctx);
  await db
    .update(groupOrders)
    .set({ status: "placed", orderId: order.order_id, version: sql`${groupOrders.version} + 1` })
    .where(eq(groupOrders.id, g.id));
  return order;
}

/** What the join screen may show before someone joins: only for a genuine link. */
export async function groupInvite(db: Db, token: string, ctx: ServiceCtx) {
  const groupId = parseShareToken(token);
  if (!groupId) return null;
  const [row] = await db
    .select({ g: groupOrders, restaurantName: restaurants.name })
    .from(groupOrders)
    .innerJoin(restaurants, eq(restaurants.id, groupOrders.restaurantId))
    .where(eq(groupOrders.id, groupId))
    .limit(1);
  if (!row) return null;
  return {
    group_id: row.g.id,
    owner_id: row.g.ownerId,
    restaurant_name: row.restaurantName,
    status: row.g.status,
    expired: expired(row.g, ctx.now),
  };
}
