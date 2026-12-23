import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { getDb } from "@/server/db/client";
import { seedCatalog } from "@/server/db/seed";
import { POST as signup } from "./auth/signup/route";
import {
  DELETE as clearCart,
  GET as viewCart,
  PATCH as updateCart,
  POST as addToCart,
} from "./cart/route";
import { POST as cancel } from "./orders/[id]/cancel/route";
import { GET as orderEvents } from "./orders/[id]/events/route";
import { GET as track } from "./orders/[id]/route";
import { GET as history } from "./orders/history/route";
import { POST as preview } from "./orders/preview/route";
import { GET as latest, POST as place } from "./orders/route";
import { GET as menu } from "./restaurants/[id]/menu/route";
import { GET as search } from "./restaurants/route";

let n = 0;
function req(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.9.0.${++n % 250}` };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function newUser(extra: Record<string, unknown> = {}) {
  const res = await signup(
    req("/api/auth/signup", {
      method: "POST",
      body: {
        email: `c${++n}-${Date.now()}@example.com`,
        password: "password1",
        diet: "veg",
        city: "Bengaluru",
        ...extra,
      },
    }),
  );
  expect(res.status).toBe(201);
  const m = /twiggy_session=([^;]*)/.exec(res.headers.get("set-cookie") ?? "");
  return `twiggy_session=${m![1]}`;
}

beforeAll(async () => {
  await seedCatalog(await getDb(), loadDataset());
});

describe("REST commerce flow", () => {
  it("search → menu → add → update → preview → place → track → cancel", async () => {
    const cookie = await newUser({ allergens: ["peanut"] });

    const s = await search(
      req("/api/restaurants?max_price=300&spice_max=3&extra_allergens_to_avoid=gluten&limit=5", {
        cookie,
      }),
    );
    expect(s.status).toBe(200);
    const sb = (await s.json()) as {
      restaurants: { matching_dishes: { price_rupees: number }[] }[];
    };
    expect(sb.restaurants.length).toBeGreaterThan(0);
    expect(sb.restaurants.length).toBeLessThanOrEqual(5);
    for (const d of sb.restaurants.flatMap((r) => r.matching_dishes)) {
      expect(d.price_rupees).toBeLessThanOrEqual(300);
    }

    const m = await menu(req("/api/restaurants/R001/menu", { cookie }), params("R001"));
    expect(m.status).toBe(200);
    const mb = (await m.json()) as { dishes: { dish_id: string; allowed: boolean }[] };
    expect(mb.dishes.find((d) => d.dish_id === "D0010")?.allowed).toBe(false);

    const blocked = await addToCart(
      req("/api/cart", { method: "POST", cookie, body: { dish_id: "D0010" } }),
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { code: string }).code).toBe("ALLERGEN_CONFLICT");

    expect(
      (await addToCart(req("/api/cart", { method: "POST", cookie, body: { dish_id: "D0001" } })))
        .status,
    ).toBe(200);
    const up = await updateCart(
      req("/api/cart", { method: "PATCH", cookie, body: { dish_id: "D0001", quantity: 1 } }),
    );
    expect(((await up.json()) as { total_rupees: number }).total_rupees).toBe(380.15);

    const p = await preview(req("/api/orders/preview", { method: "POST", cookie }));
    expect(p.status).toBe(201);
    const { confirmation_id } = (await p.json()) as { confirmation_id: string };

    const o = await place(
      req("/api/orders", { method: "POST", cookie, body: { confirmation_id } }),
    );
    expect(o.status).toBe(201);
    const order = (await o.json()) as { order_id: string; status: string };
    expect(order.status).toBe("PLACED");

    const again = await place(
      req("/api/orders", { method: "POST", cookie, body: { confirmation_id } }),
    );
    expect(((await again.json()) as { order_id: string }).order_id).toBe(order.order_id);

    const t = await track(req(`/api/orders/${order.order_id}`, { cookie }), params(order.order_id));
    expect(t.status).toBe(200);

    // Live tracking (G3): an event stream whose first event is the order itself.
    const live = await orderEvents(
      req(`/api/orders/${order.order_id}/events`, { cookie }),
      params(order.order_id),
    );
    expect(live.status).toBe(200);
    expect(live.headers.get("content-type")).toContain("text/event-stream");
    const reader = live.body!.getReader();
    let text = "";
    while (!text.includes("event: order\n")) {
      text += new TextDecoder().decode((await reader.read()).value);
    }
    await reader.cancel();
    expect(text).toContain(`"order_id":"${order.order_id}"`);
    expect(text).toContain(`"status":"PLACED"`);
    expect(
      ((await (await latest(req("/api/orders", { cookie }))).json()) as { order_id: string })
        .order_id,
    ).toBe(order.order_id);

    const c = await cancel(
      req(`/api/orders/${order.order_id}/cancel`, { method: "POST", cookie }),
      params(order.order_id),
    );
    expect(c.status).toBe(200);
    expect(((await c.json()) as { status: string }).status).toBe("CANCELLED");

    const h = await history(req("/api/orders/history", { cookie }));
    expect(h.status).toBe(200);
    expect(await h.json()).toMatchObject({
      orders: [
        { order_id: order.order_id, status: "CANCELLED", restaurant: { restaurant_id: "R001" } },
      ],
    });
  });

  it("every commerce route is 401 without a session", async () => {
    const r = [
      await search(req("/api/restaurants")),
      await menu(req("/api/restaurants/R001/menu"), params("R001")),
      await viewCart(req("/api/cart")),
      await addToCart(req("/api/cart", { method: "POST", body: { dish_id: "D0001" } })),
      await clearCart(req("/api/cart", { method: "DELETE" })),
      await preview(req("/api/orders/preview", { method: "POST" })),
      await place(req("/api/orders", { method: "POST", body: { confirmation_id: "x" } })),
      await latest(req("/api/orders")),
      await history(req("/api/orders/history")),
      await orderEvents(req("/api/orders/O1/events"), params("O1")),
    ];
    expect(r.map((x) => x.status)).toEqual(Array(r.length).fill(401));
  });

  it("user A gets 404 for user B's order and confirmation id", async () => {
    const a = await newUser();
    const b = await newUser();
    await addToCart(req("/api/cart", { method: "POST", cookie: b, body: { dish_id: "D0001" } }));
    const { confirmation_id } = (await (
      await preview(req("/api/orders/preview", { method: "POST", cookie: b }))
    ).json()) as { confirmation_id: string };

    // A's cart has the same contents; B's confirmation id still doesn't work for A.
    await addToCart(req("/api/cart", { method: "POST", cookie: a, body: { dish_id: "D0001" } }));
    const steal = await place(
      req("/api/orders", { method: "POST", cookie: a, body: { confirmation_id } }),
    );
    expect(steal.status).toBe(404);
    expect(((await steal.json()) as { code: string }).code).toBe("CONFIRMATION_NOT_FOUND");

    const ob = (await (
      await place(req("/api/orders", { method: "POST", cookie: b, body: { confirmation_id } }))
    ).json()) as { order_id: string };
    expect(
      (await track(req(`/api/orders/${ob.order_id}`, { cookie: a }), params(ob.order_id))).status,
    ).toBe(404);
    const cx = await cancel(
      req(`/api/orders/${ob.order_id}/cancel`, { method: "POST", cookie: a }),
      params(ob.order_id),
    );
    expect(cx.status).toBe(404);
    const spy = await orderEvents(
      req(`/api/orders/${ob.order_id}/events`, { cookie: a }),
      params(ob.order_id),
    );
    expect(spy.status).toBe(404);
    expect(((await spy.json()) as { code: string }).code).toBe("ORDER_NOT_FOUND");

    const ha = (await (await history(req("/api/orders/history", { cookie: a }))).json()) as {
      orders: { order_id: string }[];
    };
    expect(ha.orders.map((o) => o.order_id)).not.toContain(ob.order_id);
    const hb = (await (await history(req("/api/orders/history", { cookie: b }))).json()) as {
      orders: { order_id: string }[];
    };
    expect(hb.orders.map((o) => o.order_id)).toEqual([ob.order_id]);
    expect((await history(req("/api/orders/history?limit=abc", { cookie: a }))).status).toBe(400);
  });

  it("query-string validation: bad numbers are a 400, not ignored", async () => {
    const cookie = await newUser();
    const r = await search(req("/api/restaurants?max_price=abc", { cookie }));
    expect(r.status).toBe(400);
  });
});
