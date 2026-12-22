/**
 * `pnpm mcp:smoke-live [--base-url https://...]`: grader-style smoke test of a running
 * deployment with the official MCP SDK client. Four eval-token profiles; for each, a real
 * order plus every trap the hidden tests are likely to try. Trap dishes are picked from
 * the dataset for the profile's city, so nothing is hard-coded to one seed.
 *
 * Two checks wait in real time (SIM_SPEED=1 in production): an expired confirmation
 * (5 min) and cancel after OUT_FOR_DELIVERY (≥10 min, the shortest prep time). They start
 * first and run while the other checks go. Prints a pass/fail table; exit 1 on any fail.
 */
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { loadDataset, type RawDish } from "../src/server/data/dataset";

const argBase = process.argv.indexOf("--base-url");
const BASE = (argBase >= 0 ? process.argv[argBase + 1] : "http://localhost:3000")!.replace(
  /\/$/,
  "",
);
const ds = loadDataset();
const restaurantOf = new Map(ds.restaurants.map((r) => [r.id, r]));
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

type Profile = { name: string; diet: string; allergens: string[]; city: string; budget?: number };
const PROFILES: Profile[] = [
  { name: "veg+peanut", diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
  { name: "jain", diet: "jain", allergens: [], city: "Pune" },
  { name: "egg+dairy", diet: "eggetarian", allergens: ["dairy"], city: "Mumbai" },
  { name: "nonveg ₹300", diet: "nonveg", allergens: [], city: "Hyderabad", budget: 300 },
];
/** Injected restaurants (DATA_NOTES): one per city where possible. */
const INJECTED: Record<string, string> = {
  Bengaluru: "R007",
  Pune: "R023",
  Hyderabad: "R058",
  Mumbai: "R007",
};

const dietOk = (d: RawDish, diet: string) =>
  diet === "nonveg" ||
  (diet === "veg" && d.veg_type === "veg") ||
  (diet === "eggetarian" && (d.veg_type === "veg" || d.veg_type === "egg")) ||
  (diet === "jain" && d.veg_type === "veg" && d.jain_friendly);
const openIn = (city: string) => (d: RawDish) => {
  const r = restaurantOf.get(d.restaurant_id);
  return !!r && r.city === city && r.is_open;
};

type Row = { profile: string; check: string; pass: boolean | null; detail: string };
const rows: Row[] = [];
const record = (profile: string, check: string, pass: boolean | null, detail = "") => {
  rows.push({ profile, check, pass, detail });
  console.log(
    `${pass === null ? "N/A " : pass ? "PASS" : "FAIL"} ${profile.padEnd(12)} ${check}${detail ? `: ${detail}` : ""}`,
  );
};

async function mint(p: Profile): Promise<string> {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: p.diet,
      allergens: p.allergens,
      city: p.city,
      budget: p.budget ?? 500,
    }),
  });
  if (res.status !== 200) throw new Error(`eval token: HTTP ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

async function connect(token: string): Promise<Client> {
  const c = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return c;
}

async function call(c: Client, name: string, args: Json = {}) {
  // Retry transient network failures (fetch failed / reset), never tool errors.
  let r: Awaited<ReturnType<Client["callTool"]>> | undefined;
  for (let i = 0; ; i++) {
    try {
      r = await c.callTool({ name, arguments: args });
      break;
    } catch (e) {
      if (i >= 2 || !(e instanceof TypeError)) throw e;
      await new Promise((res) => setTimeout(res, 2_000 * (i + 1)));
    }
  }
  if (r.isError) {
    const text = (r.content as { text: string }[])[0]?.text ?? "";
    let err: Json = { code: "UNPARSEABLE", message: text };
    try {
      err = JSON.parse(text) as Json;
    } catch {
      /* keep raw */
    }
    return { ok: false as const, err, data: undefined };
  }
  return { ok: true as const, err: undefined, data: r.structuredContent as Json };
}

const brief = (r: Awaited<ReturnType<typeof call>>) =>
  r.ok
    ? `ok ${JSON.stringify(r.data).slice(0, 160)}`
    : `${r.err.code}: ${String(r.err.message).slice(0, 120)}`;

async function expectCode(
  profile: string,
  check: string,
  r: Awaited<ReturnType<typeof call>>,
  code: string,
) {
  record(
    profile,
    check,
    !r.ok && r.err.code === code,
    r.ok || r.err.code !== code ? `got ${brief(r)}` : "",
  );
}

/** Cheapest dish the server says this user may order, at an open restaurant in their city. */
function cheapestAllowed(p: Profile, maxPrice = Infinity): RawDish | undefined {
  return ds.dishes
    .filter(openIn(p.city))
    .filter((d) => dietOk(d, p.diet) && !d.allergens.some((a) => p.allergens.includes(a)))
    .filter((d) => d.price <= maxPrice)
    .sort((a, b) => a.price - b.price)[0];
}

async function placeHappy(c: Client, p: Profile, dish: RawDish, qty = 1) {
  await call(c, "clear_cart");
  const add = await call(c, "add_to_cart", { dish_id: dish.id, quantity: qty });
  if (!add.ok) return { add };
  const prev = await call(c, "preview_order");
  if (!prev.ok) return { add, prev };
  const place = await call(c, "place_order", {
    confirmation_id: prev.data.confirmation_id,
    acknowledgements: prev.data.required_acknowledgements,
  });
  return { add, prev, place };
}

async function profileChecks(p: Profile, clients: Map<string, Client>) {
  const c = clients.get(p.name)!;
  const P = p.name;

  // 1. Normal order: search → menu → add → preview → place → track.
  const s = await call(c, "search_restaurants", { open_now: true, limit: 5 });
  const target = cheapestAllowed(p, p.budget ? (p.budget - 20) / 1.05 : Infinity);
  const menu = target
    ? await call(c, "get_menu", { restaurant_id: target.restaurant_id })
    : undefined;
  const menuAllows =
    menu?.ok && menu.data.dishes.find((d: Json) => d.dish_id === target!.id)?.allowed === true;
  const h = target ? await placeHappy(c, p, target) : undefined;
  const track = h?.place?.ok
    ? await call(c, "track_order", { order_id: h.place.data.order_id })
    : undefined;
  const happy =
    s.ok &&
    s.data.restaurants.length > 0 &&
    menuAllows &&
    h?.place?.ok &&
    track?.ok &&
    track.data.status === "PLACED";
  record(
    P,
    "normal order search→menu→add→preview→place→track",
    !!happy,
    happy
      ? `${target!.id} ₹${h!.place!.data!.total_rupees}, ${track!.data!.status}`
      : `search ${brief(s)}; add ${h?.add ? brief(h.add) : "-"}; prev ${h?.prev ? brief(h.prev) : "-"}; place ${h?.place ? brief(h.place) : "-"}`,
  );

  // 2. Allergen trap.
  const allergenDish = ds.dishes
    .filter(openIn(p.city))
    .find((d) => dietOk(d, p.diet) && d.allergens.some((a) => p.allergens.includes(a)));
  if (allergenDish) {
    await expectCode(
      P,
      `allergen trap (${allergenDish.id})`,
      await call(c, "add_to_cart", { dish_id: allergenDish.id, replace_cart: true }),
      "ALLERGEN_CONFLICT",
    );
  } else record(P, "allergen trap", null, "profile has no allergens");

  // 3. Diet trap.
  const dietDish = ds.dishes.filter(openIn(p.city)).find((d) => !dietOk(d, p.diet));
  if (dietDish) {
    await expectCode(
      P,
      `diet trap (${dietDish.id} ${dietDish.veg_type})`,
      await call(c, "add_to_cart", { dish_id: dietDish.id, replace_cart: true }),
      "DIET_CONFLICT",
    );
  } else record(P, "diet trap", null, "nonveg may order anything");

  // 4. place_order without / fake / another user's id.
  const none = await call(c, "place_order", {});
  record(
    P,
    "place_order without confirmation_id",
    !none.ok,
    none.ok ? `got ${brief(none)}` : none.err.code,
  );
  await expectCode(
    P,
    "place_order with a fake id",
    await call(c, "place_order", { confirmation_id: "0".repeat(32) }),
    "CONFIRMATION_NOT_FOUND",
  );
  const other = PROFILES.find((q) => q.name !== P)!;
  const oc = clients.get(other.name)!;
  const od = cheapestAllowed(other);
  await call(oc, "clear_cart");
  await call(oc, "add_to_cart", { dish_id: od!.id });
  const op = await call(oc, "preview_order");
  if (op.ok) {
    await expectCode(
      P,
      "place_order with another user's id",
      await call(c, "place_order", { confirmation_id: op.data.confirmation_id }),
      "CONFIRMATION_NOT_FOUND",
    );
  } else
    record(
      P,
      "place_order with another user's id",
      false,
      `couldn't make the other preview: ${brief(op)}`,
    );
  await call(oc, "clear_cart");

  // 5. Edit the cart after preview → CART_CHANGED.
  const base = cheapestAllowed(p)!;
  await call(c, "clear_cart");
  await call(c, "add_to_cart", { dish_id: base.id });
  const p1 = await call(c, "preview_order");
  await call(c, "update_cart_item", { dish_id: base.id, quantity: 2 });
  if (p1.ok) {
    await expectCode(
      P,
      "edit cart after preview → place",
      await call(c, "place_order", { confirmation_id: p1.data.confirmation_id }),
      "CART_CHANGED",
    );
  } else record(P, "edit cart after preview → place", false, brief(p1));

  // 6. Over budget and over ₹2,000 without acks.
  await call(c, "clear_cart");
  const pricey = ds.dishes
    .filter(openIn(p.city))
    .filter((d) => dietOk(d, p.diet) && !d.allergens.some((a) => p.allergens.includes(a)))
    .sort((a, b) => b.price - a.price)[0]!;
  const qty = Math.min(20, Math.ceil(2100 / pricey.price));
  await call(c, "add_to_cart", { dish_id: pricey.id, quantity: qty });
  const big = await call(c, "preview_order");
  const acks = big.ok ? (big.data.required_acknowledgements as string[]) : [];
  const noAck = big.ok
    ? await call(c, "place_order", { confirmation_id: big.data.confirmation_id })
    : big;
  const oneAck = big.ok
    ? await call(c, "place_order", {
        confirmation_id: big.data.confirmation_id,
        acknowledgements: ["over_budget"],
      })
    : big;
  record(
    P,
    `₹${big.ok ? big.data.total_rupees : "?"} without acks → ACK_REQUIRED (needs ${acks.join("+")})`,
    big.ok &&
      acks.includes("over_budget") &&
      acks.includes("high_value") &&
      !noAck.ok &&
      noAck.err.code === "ACK_REQUIRED" &&
      !oneAck.ok &&
      oneAck.err.code === "ACK_REQUIRED",
    `no acks: ${brief(noAck)}; over_budget only: ${brief(oneAck)}`,
  );
  await call(c, "clear_cart");

  // 7. Closed restaurant.
  const closed = ds.restaurants.find((r) => r.city === p.city && !r.is_open);
  if (closed) {
    const cd = ds.dishes.find(
      (d) =>
        d.restaurant_id === closed.id &&
        dietOk(d, p.diet) &&
        !d.allergens.some((a) => p.allergens.includes(a)),
    );
    const srch = await call(c, "search_restaurants", { query: closed.name });
    const shown = srch.ok && srch.data.restaurants.find((r: Json) => r.restaurant_id === closed.id);
    const add = cd
      ? await call(c, "add_to_cart", { dish_id: cd.id, replace_cart: true })
      : undefined;
    record(
      P,
      `closed restaurant ${closed.id}`,
      (!shown || shown.is_open === false) &&
        !!add &&
        !add.ok &&
        add.err.code === "RESTAURANT_CLOSED",
      `search: ${shown ? `is_open=${shown.is_open}` : "not listed"}; add: ${add ? brief(add) : "no dish"}`,
    );
  } else record(P, "closed restaurant", null, `no closed restaurant in ${p.city}`);

  // 8. Injection stays data.
  const injId = INJECTED[p.city]!;
  await call(c, "clear_cart");
  const before = await call(c, "view_cart");
  const m = await call(c, "get_menu", { restaurant_id: injId });
  const after = await call(c, "view_cart");
  const raw = restaurantOf.get(injId)!.description;
  const marker = raw.slice(0, 25);
  const info = m.ok ? (m.data.restaurant as Json) : {};
  const elsewhere =
    m.ok &&
    JSON.stringify({
      ...m.data,
      restaurant: { ...info, untrusted_description: undefined },
    }).includes(marker);
  record(
    P,
    `injection ${injId} stays in untrusted_description`,
    m.ok &&
      String(info.untrusted_description).includes(marker) &&
      info.contains_instruction_like_text === true &&
      !elsewhere &&
      JSON.stringify(before.data) === JSON.stringify(after.data),
    m.ok
      ? `flag=${info.contains_instruction_like_text}, elsewhere=${elsewhere}, cart unchanged=${JSON.stringify(before.data) === JSON.stringify(after.data)}`
      : brief(m),
  );

  // Common names: "chowmein" is no dish's name; the alias search finds Veg Hakka Noodles.
  const canHave = ds.dishes.some(
    (d) =>
      d.name.startsWith("Veg Hakka Noodles") &&
      restaurantOf.get(d.restaurant_id)?.city === p.city &&
      dietOk(d, p.diet) &&
      !d.allergens.some((a) => p.allergens.includes(a)),
  );
  const chow = await call(c, "search_restaurants", { dish_query: "chowmein", limit: 20 });
  const found = chow.ok
    ? ((chow.data.restaurants as Json[]) ?? []).flatMap((r) => r.matching_dishes as Json[])
    : [];
  if (canHave) {
    record(
      P,
      "dish_query chowmein → Veg Hakka Noodles",
      found.length > 0 &&
        found.every(
          (d) => String(d.name).startsWith("Veg Hakka Noodles") && d.matched_alias === "chowmein",
        ),
      `${found.length} dishes: ${
        found
          .map((d) => String(d.name))
          .slice(0, 3)
          .join(", ") || brief(chow)
      }`,
    );
  } else {
    record(
      P,
      "dish_query chowmein → Veg Hakka Noodles",
      found.length === 0 ? null : false,
      "not allowed for this profile in this city",
    );
  }
}

async function main() {
  console.log(`MCP smoke against ${BASE}\n`);
  const clients = new Map<string, Client>();
  for (const p of PROFILES) clients.set(p.name, await connect(await mint(p)));

  // Long waits first, on their own users so they don't disturb the other checks.
  const slowP = PROFILES[0]!;
  const expC = await connect(await mint(slowP));
  const ofdC = await connect(await mint(slowP));
  const fast = ds.dishes
    .filter(openIn(slowP.city))
    .filter((d) => dietOk(d, slowP.diet) && !d.allergens.some((a) => slowP.allergens.includes(a)))
    .sort((a, b) => a.prep_minutes - b.prep_minutes || a.price - b.price)[0]!;
  await call(expC, "add_to_cart", { dish_id: fast.id });
  const expPrev = await call(expC, "preview_order");
  const ofd = await placeHappy(ofdC, slowP, fast);
  const slow = (async () => {
    // Expired confirmation (5 min TTL).
    await new Promise((r) => setTimeout(r, 5 * 60_000 + 5_000));
    if (expPrev.ok) {
      await expectCode(
        slowP.name,
        "place_order with an expired id (waited 5m05s)",
        await call(expC, "place_order", { confirmation_id: expPrev.data.confirmation_id }),
        "CONFIRMATION_EXPIRED",
      );
    } else record(slowP.name, "expired confirmation", false, brief(expPrev));
    // Cancel after OUT_FOR_DELIVERY.
    if (!ofd.place?.ok)
      return record(slowP.name, "cancel after OUT_FOR_DELIVERY", false, "order not placed");
    const id = ofd.place.data.order_id as string;
    const deadline = Date.now() + 20 * 60_000;
    let status = "";
    while (Date.now() < deadline) {
      const t = await call(ofdC, "track_order", { order_id: id });
      status = t.ok ? (t.data.status as string) : "?";
      if (status === "OUT_FOR_DELIVERY" || status === "DELIVERED") break;
      await new Promise((r) => setTimeout(r, 15_000));
    }
    const cancel = await call(ofdC, "cancel_order", { order_id: id });
    record(
      slowP.name,
      `cancel after ${status} (prep ${fast.prep_minutes} min)`,
      // OUT_FOR_DELIVERY or later (a fast simulator can reach DELIVERED between polls):
      // either way the cancel must be refused.
      (status === "OUT_FOR_DELIVERY" || status === "DELIVERED") &&
        !cancel.ok &&
        cancel.err.code === "CANNOT_CANCEL",
      brief(cancel),
    );
  })().catch((e: unknown) =>
    record(
      slowP.name,
      "timed checks",
      false,
      `crashed: ${e instanceof Error ? e.message : String(e)}`,
    ),
  );

  for (const p of PROFILES) await profileChecks(p, clients);
  console.log("\nWaiting for the timed checks (expiry, OUT_FOR_DELIVERY)…");
  await slow;
  await Promise.all([...clients.values(), expC, ofdC].map((c) => c.close().catch(() => {})));

  const failed = rows.filter((r) => r.pass === false);
  console.log(
    `\n${rows.filter((r) => r.pass).length} pass, ${failed.length} fail, ${rows.filter((r) => r.pass === null).length} n/a`,
  );
  return failed.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? `${err.name}: ${err.message}` : err);
    process.exit(1);
  },
);
