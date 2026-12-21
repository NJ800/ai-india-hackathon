import { sql } from "drizzle-orm";
import {
  boolean,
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
 * Carts, previews and orders arrive in Phase 3 with their own migration.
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

export type User = typeof users.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
