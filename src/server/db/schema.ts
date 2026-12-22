import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  primaryKey,
  doublePrecision,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { Allergen, Diet, VegType } from "../domain";

/**
 * Database schema. Money is integer paise. Timestamps are timestamptz (UTC).
 * Carts, previews and orders were added in Phase 3 (migration 0002).
 */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Lower-cased. Null for users minted by /api/eval/token (they never log in). */
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  diet: text("diet").$type<Diet>().notNull(),
  allergens: text("allergens")
    .array()
    .$type<Allergen[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
  city: text("city").notNull(),
  /** Optional delivery point; ETA falls back to the city centroid when null. */
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  budgetPaise: integer("budget_paise").notNull(),
  isEval: boolean("is_eval").notNull().default(false),
  /** Embedded in session JWTs; bumping it (logout) invalidates every existing session cookie. */
  sessionVersion: integer("session_version").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** MCP bearer tokens. Only the SHA-256 of the token is stored. */
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("mcp_tokens_user_idx").on(t.userId)],
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Untrusted dataset text. Never drives behaviour. */
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city_cuisine_idx").on(t.city, t.cuisine)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").$type<VegType>().notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    /** Null would mean "unknown" (blocked for users with allergens). The dataset has none. */
    allergens: text("allergens").array().$type<Allergen[]>(),
    pricePaise: integer("price_paise").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)],
);

/** One active cart per user, locked to one restaurant. */
export const carts = pgTable("carts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.dishId] }),
    check("cart_items_quantity_range", sql`${t.quantity} BETWEEN 1 AND 20`),
  ],
);

/** A priced snapshot the user must confirm. `id` is the confirmation_id (128-bit random). */
export const orderPreviews = pgTable(
  "order_previews",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    cartHash: text("cart_hash").notNull(),
    subtotalPaise: integer("subtotal_paise").notNull(),
    deliveryFeePaise: integer("delivery_fee_paise").notNull(),
    taxesPaise: integer("taxes_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    requiredAcknowledgements: text("required_acknowledgements").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    orderId: uuid("order_id"),
  },
  (t) => [index("order_previews_user_idx").on(t.userId)],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    /** One order per preview: the DB itself refuses a second order for the same confirmation. */
    previewId: text("preview_id")
      .notNull()
      .unique()
      .references(() => orderPreviews.id),
    subtotalPaise: integer("subtotal_paise").notNull(),
    deliveryFeePaise: integer("delivery_fee_paise").notNull(),
    taxesPaise: integer("taxes_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    acknowledgements: text("acknowledgements").array().notNull(),
    /** Delivery point captured at placement (from the profile; never from dataset text). */
    deliveryLat: doublePrecision("delivery_lat").notNull(),
    deliveryLng: doublePrecision("delivery_lng").notNull(),
    /** Last status computed on read (persisted lazily). The schedule below is the truth. */
    status: text("status").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull(),
    preparingAt: timestamp("preparing_at", { withTimezone: true }).notNull(),
    outForDeliveryAt: timestamp("out_for_delivery_at", { withTimezone: true }).notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** COD (default; the only option over MCP) or ONLINE (Razorpay test mode, web checkout only). */
    paymentMethod: text("payment_method").$type<PaymentMethod>().notNull().default("COD"),
    paymentStatus: text("payment_status")
      .$type<OrderPaymentStatus>()
      .notNull()
      .default("PAY_ON_DELIVERY"),
    /** Set for ONLINE orders: the verified payment that paid for this order. */
    paymentId: uuid("payment_id")
      .unique()
      .references(() => payments.id, { onDelete: "set null" }),
  },
  (t) => [index("orders_user_placed_idx").on(t.userId, t.placedAt)],
);

export type PaymentMethod = "COD" | "ONLINE";
export type OrderPaymentStatus =
  "PAY_ON_DELIVERY" | "NOT_CHARGED" | "PAID" | "REFUND_PENDING" | "REFUNDED";
/** CREATED → PAID (verified, captured) → PLACED; or PAID/PLACED → REFUND_PENDING → REFUNDED. */
export type PaymentStatus =
  | "CREATED"
  | "PAID"
  | "PLACED"
  | "REFUND_PENDING"
  | "REFUNDED"
  /** Never paid; closed by the reconcile sweep a day after creation. */
  | "EXPIRED";

/**
 * Online payments (B8, Razorpay test mode). Pay first, then place: one row per
 * confirmed preview, created before Checkout opens. The order is placed only
 * after the payment signature and amount are verified, with the same checks as
 * place_order. Secrets never touch this table.
 */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    previewId: text("preview_id")
      .notNull()
      .unique()
      .references(() => orderPreviews.id, { onDelete: "cascade" }),
    razorpayOrderId: text("razorpay_order_id").notNull().unique(),
    amountPaise: integer("amount_paise").notNull(),
    /** The acknowledgements the user gave when starting payment (re-checked at placement). */
    acknowledgements: text("acknowledgements").array().notNull(),
    status: text("status").$type<PaymentStatus>().notNull(),
    razorpayPaymentId: text("razorpay_payment_id").unique(),
    refundId: text("refund_id"),
    /** Why it was refunded (an error code such as CART_CHANGED, or CANCELLED). */
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("payments_user_idx").on(t.userId), index("payments_status_idx").on(t.status)],
);

/** Webhook events already processed (x-razorpay-event-id), so a retried delivery does nothing twice. */
export const paymentEvents = pgTable("payment_events", {
  eventId: text("event_id").primaryKey(),
  event: text("event").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Line items, snapshotted at placement so later catalog changes don't rewrite history. */
export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    quantity: integer("quantity").notNull(),
    vegType: text("veg_type").notNull(),
    allergens: text("allergens").array(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

/**
 * Group orders (B7). The owner (a signed-in user) shares a link; guests join with
 * a name, diet and allergens and add their own items. Only the owner previews and
 * places, through their own cart and the normal preview → confirm → place flow.
 * The share token is an HMAC of the id (never stored); guests hold a per-member
 * secret cookie, stored here only as a SHA-256 hash.
 */
export const groupOrders = pgTable(
  "group_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    /** open | locked | placed */
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    /** After this the link stops working for joins and guest edits. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Hash of the owner's cart right after the last sync, to tell the owner's own edits apart. */
    syncedCartHash: text("synced_cart_hash"),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    /** Bumped on every change, so clients can poll cheaply. */
    version: integer("version").notNull().default(0),
  },
  (t) => [index("group_orders_owner_idx").on(t.ownerId)],
);

export const groupMembers = pgTable(
  "group_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Null for the owner: their live profile is used instead. */
    diet: text("diet").$type<Diet>(),
    allergens: text("allergens")
      .array()
      .$type<Allergen[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    isOwner: boolean("is_owner").notNull().default(false),
    secretHash: text("secret_hash"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("group_members_group_idx").on(t.groupId)],
);

export const groupItems = pgTable(
  "group_items",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.memberId, t.dishId] }),
    index("group_items_group_idx").on(t.groupId),
    check("group_items_qty", sql`${t.quantity} between 1 and 20`),
  ],
);

export type User = typeof users.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
