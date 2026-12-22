import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { cartItems, carts, dishes, orderItems, orders, restaurants } from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import { lockCart, MAX_QUANTITY, viewCart } from "./cart";
import { checkDish, loadProfile, type ServiceCtx } from "./config";
import { restaurantIsOpen } from "./hours";
import { rupees } from "./pricing";
import { usualOrder } from "./usual";

/**
 * Reorder a past order (or "your usual") into the cart. Every line is checked
 * again against today's state: the dish still exists, the restaurant is open,
 * the CURRENT profile allows it (diet and allergens may have changed), the
 * quantity limit. Lines that fail are dropped with a reason; prices are today's.
 * It only fills the cart: placing still needs preview_order → explicit yes →
 * place_order, with any acknowledgements.
 */

const reorderSchema = z
  .object({
    order_id: z.string().trim().optional(),
    usual: z.boolean().optional(),
    replace_cart: z.boolean().optional(),
  })
  .strict()
  .refine((v) => (v.order_id !== undefined) !== (v.usual === true), {
    message: "Give either order_id or usual: true",
  });

export interface DroppedLine {
  dish_id: string;
  name: string;
  code: "DISH_NOT_FOUND" | "RESTAURANT_CLOSED" | "DIET_CONFLICT" | "ALLERGEN_CONFLICT";
  message: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function sourceLines(db: Db, userId: string, f: z.infer<typeof reorderSchema>) {
  if (f.usual) {
    const u = await usualOrder(db, userId);
    if (!u) throw new AppError("ORDER_NOT_FOUND", "You don't have a usual order yet", 404);
    return {
      source: "usual" as const,
      lines: u.items.map((i) => ({ dishId: i.dish_id, name: i.name, quantity: i.quantity })),
      pricesBefore: null,
    };
  }
  const id = f.order_id!;
  // Another user's id, or a malformed one, looks exactly like a missing order.
  const [o] = UUID.test(id)
    ? await db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.userId, userId)))
        .limit(1)
    : [];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "No such order", 404);
  const rows = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
  return {
    source: o.id,
    lines: rows.map((r) => ({ dishId: r.dishId, name: r.name, quantity: r.quantity })),
    pricesBefore: new Map(rows.map((r) => [r.dishId, r.unitPricePaise])),
  };
}

export async function reorder(db: Db, userId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(reorderSchema, input);
  const { source, lines, pricesBefore } = await sourceLines(db, userId, f);

  const result = await db.transaction(async (tx) => {
    const user = await loadProfile(tx, userId);
    const found = lines.length
      ? await tx
          .select({ dish: dishes, restaurant: restaurants })
          .from(dishes)
          .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
          .where(
            inArray(
              dishes.id,
              lines.map((l) => l.dishId),
            ),
          )
      : [];
    const byId = new Map(found.map((r) => [r.dish.id, r]));

    const dropped: DroppedLine[] = [];
    const keep: { dishId: string; name: string; quantity: number; restaurantId: string }[] = [];
    const priceChanges: {
      dish_id: string;
      name: string;
      was_rupees: number;
      now_rupees: number;
    }[] = [];
    for (const l of lines) {
      const row = byId.get(l.dishId);
      if (!row) {
        dropped.push({
          dish_id: l.dishId,
          name: l.name,
          code: "DISH_NOT_FOUND",
          message: "No longer on the menu",
        });
        continue;
      }
      if (!restaurantIsOpen(row.restaurant, ctx.now, ctx.enforceHours)) {
        dropped.push({
          dish_id: l.dishId,
          name: row.dish.name,
          code: "RESTAURANT_CLOSED",
          message: `${row.restaurant.name} is closed`,
        });
        continue;
      }
      const block = checkDish(row.dish, user).blocked_reasons[0];
      if (block) {
        dropped.push({
          dish_id: l.dishId,
          name: row.dish.name,
          code: block.code as DroppedLine["code"],
          message: block.message,
        });
        continue;
      }
      const was = pricesBefore?.get(l.dishId);
      if (was !== undefined && was !== row.dish.pricePaise) {
        priceChanges.push({
          dish_id: l.dishId,
          name: row.dish.name,
          was_rupees: rupees(was),
          now_rupees: rupees(row.dish.pricePaise),
        });
      }
      keep.push({
        dishId: l.dishId,
        name: row.dish.name,
        quantity: Math.min(l.quantity, MAX_QUANTITY),
        restaurantId: row.restaurant.id,
      });
    }

    const restaurantId = keep[0]?.restaurantId;
    if (!restaurantId) {
      throw new AppError(
        "NOTHING_TO_REORDER",
        "None of those items can be ordered right now",
        409,
        { dropped },
      );
    }

    // Never silently throw away a cart the user is building.
    const cart = await lockCart(tx, userId, restaurantId);
    const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, userId));
    if (existing.length > 0 && !f.replace_cart) {
      throw new AppError(
        "CART_NOT_EMPTY",
        "Your cart already has items. Pass replace_cart: true to replace them with this order.",
        409,
        { cart_restaurant_id: cart.restaurantId, cart_item_count: existing.length },
      );
    }
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx
      .update(carts)
      .set({ restaurantId, updatedAt: ctx.now })
      .where(eq(carts.userId, userId));
    await tx
      .insert(cartItems)
      .values(keep.map((k) => ({ userId, dishId: k.dishId, quantity: k.quantity })));

    return {
      source,
      added: keep.map((k) => ({ dish_id: k.dishId, name: k.name, quantity: k.quantity })),
      dropped,
      price_changes: priceChanges,
    };
  });

  return { reorder: result, cart: await viewCart(db, userId, ctx) };
}
