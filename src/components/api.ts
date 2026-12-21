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

export const rupees = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export interface Profile {
  email: string;
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

export interface CartView {
  restaurant: { restaurant_id: string; name: string; is_open: boolean } | null;
  items: { dish_id: string; name: string; quantity: number; line_total_rupees: number }[];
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
  items: { dish_id: string; name: string; quantity: number }[];
  total_rupees: number;
  eta_min: number;
  expected_delivery_at: string;
  can_cancel: boolean;
  timeline: { status: string; at: string; reached: boolean }[];
}
