import { createHash } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { cartItems, carts, dishes, restaurants, type Dish, type Restaurant } from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import { checkDish, loadProfile, throwIfBlocked, type Q, type ServiceCtx } from "./config";
import { etaMinutes, haversineKm, userLocation } from "./eta";
import { restaurantIsOpen } from "./hours";
import { HIGH_VALUE_THRESHOLD_PAISE, priceCart, rupees } from "./pricing";

export const MAX_QUANTITY = 20;

const dishId = z.string().trim().max(10);
export const addToCartSchema = z.object({
  dish_id: dishId,
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
  replace_cart: z.boolean().default(false),
});
export const updateCartItemSchema = z.object({
  dish_id: dishId,
  /** 0 removes the item. */
  quantity: z.number().int().min(0).max(MAX_QUANTITY),
});

export interface CartLine {
  dish: Dish;
  quantity: number;
}

/** Current cart lines with their dishes, in a stable order. */
export async function loadCart(q: Q, userId: string) {
  const rows = await q
    .select({ dish: dishes, quantity: cartItems.quantity, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, userId))
    .orderBy(asc(cartItems.dishId));
  const restaurant: Restaurant | null = rows[0]?.restaurant ?? null;
  return { restaurant, lines: rows.map((r) => ({ dish: r.dish, quantity: r.quantity })) };
}

/**
 * Fingerprint of the cart's contents. A preview stores it; place_order
 * recomputes it, so any change between the two (add, remove, quantity,
 * restaurant) is detected as CART_CHANGED.
 */
export function cartHash(restaurantId: string | null, lines: readonly CartLine[]): string {
  const items = lines
    .map((l) => [l.dish.id, l.quantity] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return createHash("sha256")
    .update(JSON.stringify([restaurantId, items]))
    .digest("hex");
}

/** ETA for a cart: the slowest dish's prep plus travel. */
export function cartEta(
  user: { city: string; lat: number | null; lng: number | null },
  restaurant: Restaurant,
  lines: readonly CartLine[],
  ctx: ServiceCtx,
): number {
  const loc = userLocation(user);
  if (!loc) throw new AppError("PROFILE_INCOMPLETE", "Profile has no usable location", 400);
  const prep = Math.max(...lines.map((l) => l.dish.prepMinutes));
  return etaMinutes(prep, haversineKm(loc, restaurant), ctx.eta);
}

export async function viewCart(db: Q, userId: string, ctx: ServiceCtx) {
  const user = await loadProfile(db, userId);
  const { restaurant, lines } = await loadCart(db, userId);
  const price = priceCart(
    lines.map((l) => ({ pricePaise: l.dish.pricePaise, quantity: l.quantity })),
  );
  const warnings: { code: string; message: string }[] = [];
  const isOpen = restaurant ? restaurantIsOpen(restaurant, ctx.now, ctx.enforceHours) : true;
  if (restaurant && !isOpen) {
    warnings.push({ code: "RESTAURANT_CLOSED", message: `${restaurant.name} is closed now` });
  }
  const items = lines.map((l) => {
    const c = checkDish(l.dish, user);
    if (!c.allowed) {
      warnings.push({
        code: c.blocked_reasons[0]!.code,
        message: `${l.dish.name} (${l.dish.id}) no longer fits your profile: ${c.blocked_reasons[0]!.message}`,
      });
    }
    return {
      dish_id: l.dish.id,
      name: l.dish.name,
      quantity: l.quantity,
      unit_price_rupees: rupees(l.dish.pricePaise),
      line_total_rupees: rupees(l.dish.pricePaise * l.quantity),
      veg_type: l.dish.vegType,
      spice_level: l.dish.spiceLevel,
      allergens: l.dish.allergens,
      allowed: c.allowed,
      blocked_reasons: c.blocked_reasons,
    };
  });
  if (price.totalPaise > user.budgetPaise) {
    warnings.push({
      code: "OVER_BUDGET",
      message: `Total ₹${rupees(price.totalPaise)} is over your ₹${rupees(user.budgetPaise)} budget`,
    });
  }
  if (price.totalPaise > HIGH_VALUE_THRESHOLD_PAISE) {
    warnings.push({ code: "HIGH_VALUE", message: "Total is above ₹2,000" });
  }
  return {
    restaurant: restaurant
      ? { restaurant_id: restaurant.id, name: restaurant.name, is_open: isOpen }
      : null,
    items,
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal_rupees: rupees(price.subtotalPaise),
    delivery_fee_rupees: rupees(price.deliveryFeePaise),
    taxes_rupees: rupees(price.taxesPaise),
    total_rupees: rupees(price.totalPaise),
    budget_rupees: rupees(user.budgetPaise),
    eta_min: restaurant && lines.length > 0 ? cartEta(user, restaurant, lines, ctx) : null,
    warnings,
  };
}

/** Lock (creating if needed) the user's cart row so concurrent edits serialize. */
export async function lockCart(tx: Q, userId: string, restaurantId: string) {
  await tx.insert(carts).values({ userId, restaurantId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

async function findDish(q: Q, id: string) {
  const [row] = await q
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, id.toUpperCase()))
    .limit(1);
  if (!row) throw new AppError("DISH_NOT_FOUND", `No dish ${id}`, 404);
  return row;
}

export async function addToCart(db: Db, userId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(addToCartSchema, input);
  await db.transaction(async (tx) => {
    const user = await loadProfile(tx, userId);
    const { dish, restaurant } = await findDish(tx, f.dish_id);
    if (!restaurantIsOpen(restaurant, ctx.now, ctx.enforceHours)) {
      throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed`, 409, {
        restaurant_id: restaurant.id,
      });
    }
    throwIfBlocked(checkDish(dish, user), dish);

    const cart = await lockCart(tx, userId, restaurant.id);
    const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, userId));
    if (cart.restaurantId !== restaurant.id) {
      if (existing.length > 0 && !f.replace_cart) {
        throw new AppError(
          "CART_RESTAURANT_CONFLICT",
          "Your cart has items from another restaurant. Pass replace_cart: true to start a new cart.",
          409,
          { cart_restaurant_id: cart.restaurantId, dish_restaurant_id: restaurant.id },
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
      existing.length = 0;
    }
    await tx
      .update(carts)
      .set({ restaurantId: restaurant.id, updatedAt: ctx.now })
      .where(eq(carts.userId, userId));

    const current = existing.find((i) => i.dishId === dish.id)?.quantity ?? 0;
    if (current + f.quantity > MAX_QUANTITY) {
      throw new AppError("QUANTITY_LIMIT", `At most ${MAX_QUANTITY} of one dish`, 409, {
        dish_id: dish.id,
        in_cart: current,
      });
    }
    await tx
      .insert(cartItems)
      .values({ userId, dishId: dish.id, quantity: current + f.quantity })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: { quantity: current + f.quantity },
      });
  });
  return viewCart(db, userId, ctx);
}

export async function updateCartItem(db: Db, userId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(updateCartItemSchema, input);
  const id = f.dish_id.toUpperCase();
  await db.transaction(async (tx) => {
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
    const [item] = cart
      ? await tx
          .select()
          .from(cartItems)
          .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, id)))
      : [];
    if (!item) throw new AppError("ITEM_NOT_IN_CART", `${id} is not in your cart`, 404);
    if (f.quantity === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, id)));
    } else {
      // Re-check: the profile or restaurant may have changed since the item was added.
      const user = await loadProfile(tx, userId);
      const { dish, restaurant } = await findDish(tx, id);
      if (!restaurantIsOpen(restaurant, ctx.now, ctx.enforceHours)) {
        throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed`, 409);
      }
      throwIfBlocked(checkDish(dish, user), dish);
      await tx
        .update(cartItems)
        .set({ quantity: f.quantity })
        .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, id)));
    }
    await tx.update(carts).set({ updatedAt: ctx.now }).where(eq(carts.userId, userId));
  });
  return viewCart(db, userId, ctx);
}

export async function clearCart(db: Db, userId: string, ctx: ServiceCtx) {
  await db.delete(carts).where(eq(carts.userId, userId)); // cascades to cart_items
  return viewCart(db, userId, ctx);
}
