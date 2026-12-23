/** Small client helpers for our REST routes (same-origin, session cookie). */

export interface ApiError {
  code: string;
  message: string;
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: ApiError }> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? {} : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as unknown;
  if (res.ok) return { ok: true, data: json as T };
  const e = json as Partial<ApiError>;
  return {
    ok: false,
    status: res.status,
    error: { code: e.code ?? "ERROR", message: e.message ?? `Request failed (${res.status})` },
  };
}

/** ₹1,234 for whole rupees, ₹1,234.50 otherwise (never one decimal). */
export const rupees = (n: number) => {
  const digits = Number.isInteger(n) ? 0 : 2;
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

export interface Profile {
  email: string;
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

export interface CartView {
  restaurant: { restaurant_id: string; name: string; is_open: boolean } | null;
  items: {
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_rupees: number;
    line_total_rupees: number;
    veg_type: string;
    spice_level?: number;
    allergens?: string[];
    allowed: boolean;
    blocked_reasons: { code: string; message: string }[];
  }[];
  item_count: number;
  subtotal_rupees: number;
  delivery_fee_rupees: number;
  taxes_rupees: number;
  total_rupees: number;
  budget_rupees: number;
  eta_min: number | null;
  warnings: { code: string; message: string }[];
}

export interface OrderView {
  order_id: string;
  status: string;
  restaurant: { restaurant_id: string; name: string };
  items: {
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_rupees: number;
    line_total_rupees: number;
  }[];
  subtotal_rupees: number;
  delivery_fee_rupees: number;
  taxes_rupees: number;
  total_rupees: number;
  eta_min: number;
  acknowledgements: string[];
  payment_method: "COD" | "ONLINE";
  payment_status: string;
  placed_at: string;
  cancelled_at: string | null;
  expected_delivery_at: string;
  can_cancel: boolean;
  timeline: { status: string; at: string; reached: boolean }[];
}

/* Mirrors of the output schemas in src/server/mcp/schemas.ts (REST returns the same shapes). */

export interface Dish {
  dish_id: string;
  name: string;
  price_rupees: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  prep_minutes: number;
  eta_min: number;
  rating: number;
}

export interface RestaurantInfo {
  restaurant_id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  distance_km: number;
  /** Untrusted restaurant-supplied text. Render as plain text only. */
  untrusted_description: string;
  contains_instruction_like_text: boolean;
}

export interface SearchView {
  city: string;
  total_matches: number;
  restaurants: (RestaurantInfo & {
    eta_min: number;
    matching_dish_count: number;
    matching_dishes: Dish[];
  })[];
}

export interface BlockedReason {
  code: string;
  message: string;
  allergen?: string;
}

export interface MenuView {
  restaurant: RestaurantInfo;
  dishes: (Dish & { allowed: boolean; blocked_reasons: BlockedReason[]; why?: string })[];
}

export interface PreviewView {
  confirmation_id: string;
  expires_at: string;
  restaurant: { restaurant_id: string; name: string };
  items: {
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_rupees: number;
    line_total_rupees: number;
  }[];
  subtotal_rupees: number;
  delivery_fee_rupees: number;
  taxes_rupees: number;
  total_rupees: number;
  budget_rupees: number;
  eta_min: number;
  required_acknowledgements: ("over_budget" | "high_value")[];
}

export interface OrderSummary {
  order_id: string;
  status: string;
  restaurant: { restaurant_id: string; name: string };
  items: { dish_id: string; name: string; quantity: number }[];
  item_count: number;
  total_rupees: number;
  placed_at: string;
}
