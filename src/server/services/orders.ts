import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import {
  carts,
  orderItems,
  orderPreviews,
  orders,
  restaurants,
  users,
  type Order,
} from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import { paymentGateway, type PaymentGateway } from "../payments/razorpay";
import { cartEta, cartHash, loadCart } from "./cart";
import { checkDish, loadProfile, throwIfBlocked, type Q, type ServiceCtx } from "./config";
import { userLocation } from "./eta";
import { restaurantIsOpen } from "./hours";
import {
  ACKNOWLEDGEMENTS,
  priceCart,
  requiredAcknowledgements,
  rupees,
  type Acknowledgement,
} from "./pricing";
import { refundPayment } from "./refunds";
import { buildSchedule, canCancel, statusAt, timeline } from "./simulator";

export const PREVIEW_TTL_MS = 5 * 60 * 1000;
const CONFIRMATION_ID = /^[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const placeOrderSchema = z.object({
  confirmation_id: z.string().max(100),
  acknowledgements: z.array(z.enum(ACKNOWLEDGEMENTS)).max(5).default([]),
});
export const trackOrderSchema = z.object({ order_id: z.string().max(100).optional() });
export const cancelOrderSchema = z.object({ order_id: z.string().max(100) });
export const listOrdersSchema = z.object({ limit: z.number().int().min(1).max(50).default(20) });

/**
 * Validate the whole cart against every rule and price it. Shared by
 * preview and place so both apply exactly the same checks.
 */
async function validateCart(q: Q, userId: string, ctx: ServiceCtx) {
  const user = await loadProfile(q, userId);
  const { restaurant, lines } = await loadCart(q, userId);
  if (!restaurant || lines.length === 0) {
    throw new AppError("CART_EMPTY", "Your cart is empty", 409);
  }
  if (!restaurantIsOpen(restaurant, ctx.now, ctx.enforceHours)) {
    throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed`, 409, {
      restaurant_id: restaurant.id,
    });
  }
  for (const l of lines) throwIfBlocked(checkDish(l.dish, user), l.dish);
  const price = priceCart(
    lines.map((l) => ({ pricePaise: l.dish.pricePaise, quantity: l.quantity })),
  );
  return {
    user,
    restaurant,
    lines,
    price,
    etaMinutes: cartEta(user, restaurant, lines, ctx),
    hash: cartHash(restaurant.id, lines),
    requiredAcks: requiredAcknowledgements(price.totalPaise, user.budgetPaise),
  };
}

/**
 * Step 1 of ordering. Validates and prices the cart and stores a preview the
 * user must confirm. Returns the confirmation_id that place_order needs.
 */
export async function previewOrder(db: Db, userId: string, ctx: ServiceCtx) {
  const v = await validateCart(db, userId, ctx);
  const id = randomBytes(16).toString("hex");
  const expiresAt = new Date(ctx.now.getTime() + PREVIEW_TTL_MS);
  await db.insert(orderPreviews).values({
    id,
    userId,
    restaurantId: v.restaurant.id,
    cartHash: v.hash,
    subtotalPaise: v.price.subtotalPaise,
    deliveryFeePaise: v.price.deliveryFeePaise,
    taxesPaise: v.price.taxesPaise,
    totalPaise: v.price.totalPaise,
    etaMinutes: v.etaMinutes,
    requiredAcknowledgements: v.requiredAcks,
    createdAt: ctx.now,
    expiresAt,
  });
  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    restaurant: { restaurant_id: v.restaurant.id, name: v.restaurant.name },
    items: v.lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      quantity: l.quantity,
      unit_price_rupees: rupees(l.dish.pricePaise),
      line_total_rupees: rupees(l.dish.pricePaise * l.quantity),
    })),
    subtotal_rupees: rupees(v.price.subtotalPaise),
    delivery_fee_rupees: rupees(v.price.deliveryFeePaise),
    taxes_rupees: rupees(v.price.taxesPaise),
    total_rupees: rupees(v.price.totalPaise),
    budget_rupees: rupees(v.user.budgetPaise),
    eta_min: v.etaMinutes,
    required_acknowledgements: v.requiredAcks,
  };
}

async function presentOrder(q: Q, o: Order, ctx: ServiceCtx) {
  const items = await q
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, o.id))
    .orderBy(asc(orderItems.dishId));
  const [r] = await q.select().from(restaurants).where(eq(restaurants.id, o.restaurantId));
  const status = statusAt(o, o.cancelledAt, ctx.now);
  return {
    order_id: o.id,
    status,
    restaurant: { restaurant_id: o.restaurantId, name: r?.name ?? o.restaurantId },
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      quantity: i.quantity,
      unit_price_rupees: rupees(i.unitPricePaise),
      line_total_rupees: rupees(i.unitPricePaise * i.quantity),
    })),
    subtotal_rupees: rupees(o.subtotalPaise),
    delivery_fee_rupees: rupees(o.deliveryFeePaise),
    taxes_rupees: rupees(o.taxesPaise),
    total_rupees: rupees(o.totalPaise),
    eta_min: o.etaMinutes,
    acknowledgements: o.acknowledgements,
    payment_method: o.paymentMethod,
    payment_status: o.paymentStatus,
    placed_at: o.placedAt.toISOString(),
    expected_delivery_at: o.deliveredAt.toISOString(),
    cancelled_at: o.cancelledAt?.toISOString() ?? null,
    can_cancel: canCancel(o, o.cancelledAt, ctx.now),
    timeline: timeline(o.placedAt, o, o.cancelledAt, ctx.now).map((e) => ({
      status: e.status,
      at: e.at.toISOString(),
      reached: e.reached,
    })),
  };
}

const notFound = () =>
  new AppError("CONFIRMATION_NOT_FOUND", "No such confirmation. Call preview_order again.", 404);

/**
 * Every place_order check, inside the caller's transaction, without writing:
 * the preview exists and is this user's, is unexpired, the cart is unchanged,
 * every required acknowledgement is given, the restaurant is open and every item
 * passes diet/allergen checks. Locks the preview, profile and cart rows. Used by
 * placeOrder and, before any money moves, by the online payment flow.
 */
export async function checkPlace(
  tx: Q,
  userId: string,
  f: z.output<typeof placeOrderSchema>,
  ctx: ServiceCtx,
) {
  if (!CONFIRMATION_ID.test(f.confirmation_id)) throw notFound();
  // Lock the preview row: concurrent place calls with the same id serialize here.
  const [p] = await tx
    .select()
    .from(orderPreviews)
    .where(and(eq(orderPreviews.id, f.confirmation_id), eq(orderPreviews.userId, userId)))
    .for("update");
  // Another user's id looks exactly like a missing one.
  if (!p) throw notFound();
  if (p.usedAt && p.orderId) return { placed: true as const, orderId: p.orderId };
  if (ctx.now.getTime() >= p.expiresAt.getTime()) {
    throw new AppError(
      "CONFIRMATION_EXPIRED",
      "This confirmation expired. Preview the order again.",
      410,
      {
        expired_at: p.expiresAt.toISOString(),
      },
    );
  }

  // Hold the profile (FOR SHARE) so a concurrent diet/allergen/budget change waits for
  // this order or is seen by it, never committed "before" it yet ignored.
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("share");
  // Lock the cart too, so it can't change between the hash check and the insert.
  await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  const { lines } = await loadCart(tx, userId);
  if (lines.length === 0 || cartHash(p.restaurantId, lines) !== p.cartHash) {
    throw new AppError("CART_CHANGED", "The cart changed after the preview. Preview again.", 409);
  }

  const v = await validateCart(tx, userId, ctx);
  // Same items but a different price (e.g. catalog re-seed) is still a change the user never saw.
  if (v.price.totalPaise !== p.totalPaise) {
    throw new AppError("CART_CHANGED", "Prices changed after the preview. Preview again.", 409, {
      previewed_total_rupees: rupees(p.totalPaise),
      current_total_rupees: rupees(v.price.totalPaise),
    });
  }
  // Acks required at preview time, plus any the current profile now requires (e.g. lower budget).
  const required = new Set<Acknowledgement>([
    ...(p.requiredAcknowledgements as Acknowledgement[]),
    ...v.requiredAcks,
  ]);
  const missing = [...required].filter((a) => !f.acknowledgements.includes(a));
  if (missing.length > 0) {
    throw new AppError(
      "ACK_REQUIRED",
      `Explicit acknowledgement required: ${missing.join(", ")}`,
      409,
      {
        missing_acknowledgements: missing,
        total_rupees: rupees(v.price.totalPaise),
        budget_rupees: rupees(v.user.budgetPaise),
      },
    );
  }

  return { placed: false as const, p, v, required };
}

/**
 * Step 2. Places the order only if, inside one transaction: the preview exists
 * and is this user's, is unexpired, the cart is unchanged since the preview,
 * every required acknowledgement is given, the restaurant is open and every
 * item still passes diet/allergen checks. Reusing a confirmation_id returns
 * the same order (idempotent), never a second one.
 */
export async function placeOrder(
  db: Db,
  userId: string,
  input: unknown,
  ctx: ServiceCtx,
  /** Set only by the payment flow, after the payment was verified (B8). Default: cash on delivery. */
  paidWith?: { paymentId: string },
) {
  const f = parseOrThrow(placeOrderSchema, input);
  if (!CONFIRMATION_ID.test(f.confirmation_id)) throw notFound();

  const orderId = await db.transaction(async (tx): Promise<string> => {
    const c = await checkPlace(tx, userId, f, ctx);
    if (c.placed) return c.orderId; // idempotent replay
    const { p, v, required } = c;

    const claimed = await tx
      .update(orderPreviews)
      .set({ usedAt: ctx.now })
      .where(and(eq(orderPreviews.id, p.id), isNull(orderPreviews.usedAt)))
      .returning({ id: orderPreviews.id });
    if (claimed.length === 0) throw notFound(); // unreachable while the row lock is held
    // Retire the user's other open previews: they priced the cart this order just consumed.
    // Otherwise refilling the same items would let an old confirmation_id place a 2nd order.
    await tx
      .update(orderPreviews)
      .set({ expiresAt: ctx.now })
      .where(
        and(
          eq(orderPreviews.userId, userId),
          isNull(orderPreviews.usedAt),
          ne(orderPreviews.id, p.id),
        ),
      );

    const loc = userLocation(v.user)!;
    const schedule = buildSchedule(ctx.now, {
      prepMinutes: Math.max(...v.lines.map((l) => l.dish.prepMinutes)),
      etaMinutes: v.etaMinutes,
      simSpeed: ctx.simSpeed,
    });
    const [o] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: v.restaurant.id,
        previewId: p.id,
        subtotalPaise: v.price.subtotalPaise,
        deliveryFeePaise: v.price.deliveryFeePaise,
        taxesPaise: v.price.taxesPaise,
        totalPaise: v.price.totalPaise,
        etaMinutes: v.etaMinutes,
        acknowledgements: [...required],
        deliveryLat: loc.lat,
        deliveryLng: loc.lng,
        status: "PLACED",
        placedAt: ctx.now,
        ...schedule,
        ...(paidWith
          ? { paymentMethod: "ONLINE", paymentStatus: "PAID", paymentId: paidWith.paymentId }
          : { paymentMethod: "COD", paymentStatus: "PAY_ON_DELIVERY" }),
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(
      v.lines.map((l) => ({
        orderId: o!.id,
        dishId: l.dish.id,
        name: l.dish.name,
        unitPricePaise: l.dish.pricePaise,
        quantity: l.quantity,
        vegType: l.dish.vegType,
        allergens: l.dish.allergens,
      })),
    );
    await tx.update(orderPreviews).set({ orderId: o!.id }).where(eq(orderPreviews.id, p.id));
    await tx.delete(carts).where(eq(carts.userId, userId));
    return o!.id;
  });

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  return presentOrder(db, order!, ctx);
}

async function findOrder(q: Q, userId: string, orderId: string | undefined) {
  if (orderId !== undefined && !UUID.test(orderId)) return undefined;
  const [o] = await q
    .select()
    .from(orders)
    .where(
      orderId ? and(eq(orders.userId, userId), eq(orders.id, orderId)) : eq(orders.userId, userId),
    )
    .orderBy(desc(orders.placedAt))
    .limit(1);
  return o;
}

/** Status of one order, or the latest one. Status is derived from time and persisted lazily. */
export async function trackOrder(db: Db, userId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(trackOrderSchema, input);
  const o = await findOrder(db, userId, f.order_id);
  if (!o) throw new AppError("ORDER_NOT_FOUND", "No such order", 404);
  const status = statusAt(o, o.cancelledAt, ctx.now);
  if (status !== o.status) {
    await db
      .update(orders)
      .set({ status })
      .where(and(eq(orders.id, o.id), eq(orders.userId, userId)));
  }
  return presentOrder(db, { ...o, status }, ctx);
}

/** Cancel while PLACED or ACCEPTED (before preparation starts); otherwise CANNOT_CANCEL. */
export async function cancelOrder(
  db: Db,
  userId: string,
  input: unknown,
  ctx: ServiceCtx,
  gateway: PaymentGateway | null = paymentGateway(),
) {
  const f = parseOrThrow(cancelOrderSchema, input);
  const o = await findOrder(db, userId, f.order_id);
  if (!o) throw new AppError("ORDER_NOT_FOUND", "No such order", 404);
  // Conditional update: only succeeds if still not cancelled and preparation hasn't started.
  const done = await db
    .update(orders)
    .set({ cancelledAt: ctx.now, status: "CANCELLED" })
    .where(
      and(
        eq(orders.id, o.id),
        eq(orders.userId, userId),
        isNull(orders.cancelledAt),
        gt(orders.preparingAt, ctx.now),
      ),
    )
    .returning();
  if (done.length === 0) {
    throw new AppError("CANNOT_CANCEL", "This order can no longer be cancelled", 409, {
      status: statusAt(o, o.cancelledAt, ctx.now),
    });
  }
  const cancelled = done[0]!;
  // Cash on delivery: nothing was charged. Paid online: refund the full amount
  // (REFUND_PENDING until the provider confirms; a failed call is retried by the cron).
  // If the refund call itself throws, the order stays cancelled and the reconcile sweep refunds it.
  if (cancelled.paymentMethod === "ONLINE") {
    if (cancelled.paymentId) {
      await refundPayment(db, cancelled.paymentId, "CANCELLED", gateway, ctx.now);
    }
  } else {
    await db
      .update(orders)
      .set({ paymentStatus: "NOT_CHARGED" })
      .where(eq(orders.id, cancelled.id));
  }
  const [fresh] = await db.select().from(orders).where(eq(orders.id, cancelled.id));
  return presentOrder(db, fresh!, ctx);
}

/**
 * The caller's recent orders, newest first, as short summaries (read-only).
 * Status is derived from time exactly as in trackOrder; nothing is written.
 * Two queries regardless of the number of orders.
 */
export async function listOrders(db: Db, userId: string, input: unknown, ctx: ServiceCtx) {
  const f = parseOrThrow(listOrdersSchema, input);
  const rows = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .leftJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(f.limit);
  if (rows.length === 0) return { orders: [] };
  const items = await db
    .select()
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        rows.map((r) => r.order.id),
      ),
    )
    .orderBy(asc(orderItems.dishId));
  return {
    orders: rows.map(({ order: o, restaurantName }) => {
      const mine = items.filter((i) => i.orderId === o.id);
      return {
        order_id: o.id,
        status: statusAt(o, o.cancelledAt, ctx.now),
        restaurant: { restaurant_id: o.restaurantId, name: restaurantName ?? o.restaurantId },
        items: mine.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity })),
        item_count: mine.reduce((n, i) => n + i.quantity, 0),
        total_rupees: rupees(o.totalPaise),
        payment_method: o.paymentMethod,
        payment_status: o.paymentStatus,
        placed_at: o.placedAt.toISOString(),
      };
    }),
  };
}
