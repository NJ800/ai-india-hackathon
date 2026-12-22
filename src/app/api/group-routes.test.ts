import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { getDb } from "@/server/db/client";
import { seedCatalog } from "@/server/db/seed";
import { POST as signup } from "./auth/signup/route";
import { POST as items } from "./groups/[id]/items/route";
import { POST as place } from "./groups/[id]/place/route";
import { POST as preview } from "./groups/[id]/preview/route";
import { GET as view } from "./groups/[id]/route";
import { POST as join } from "./groups/join/route";
import { POST as create } from "./groups/route";

let n = 0;
function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": init.ip ?? `10.8.0.${++n % 250}` };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function host() {
  const res = await signup(
    req("/api/auth/signup", {
      method: "POST",
      body: {
        email: `g${++n}-${Date.now()}@example.com`,
        password: "password1",
        diet: "veg",
        city: "Bengaluru",
      },
    }),
  );
  const m = /twiggy_session=([^;]*)/.exec(res.headers.get("set-cookie") ?? "");
  return `twiggy_session=${m![1]}`;
}

async function newGroup(cookie: string) {
  const res = await create(
    req("/api/groups", { method: "POST", body: { restaurant_id: "R001" }, cookie }),
  );
  expect(res.status).toBe(201);
  return (await res.json()) as { group_id: string; share_token: string };
}

async function joinAs(token: string, name: string, ip?: string) {
  return join(
    req("/api/groups/join", {
      method: "POST",
      body: { token, name, diet: "veg", allergens: [] },
      ...(ip ? { ip } : {}),
    }),
  );
}

beforeAll(async () => {
  await seedCatalog(await getDb(), loadDataset());
});

describe("group order routes", () => {
  it("join sets an httpOnly per-group cookie; the guest uses it, outsiders get 404", async () => {
    const owner = await host();
    const g = await newGroup(owner);
    const res = await joinAs(g.share_token, "Asha");
    expect(res.status).toBe(201);
    const set = res.headers.get("set-cookie") ?? "";
    expect(set).toMatch(new RegExp(`^twiggy_group_${g.group_id}=`));
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=lax/i);
    expect(set).toMatch(/Max-Age=7200/);
    const guest = set.split(";")[0]!;

    const add = await items(
      req(`/api/groups/${g.group_id}/items`, {
        method: "POST",
        body: { dish_id: "D0005", quantity: 2 },
        cookie: guest,
      }),
      params(g.group_id),
    );
    expect(add.status).toBe(200);
    const v = (await add.json()) as { me: { name: string }; subtotal_rupees: number };
    expect(v.me.name).toBe("Asha");
    expect(v.subtotal_rupees).toBe(572);

    // No cookie, no session; or a different signed-in user: nothing.
    expect((await view(req(`/api/groups/${g.group_id}`), params(g.group_id))).status).toBe(404);
    const stranger = await host();
    expect(
      (await view(req(`/api/groups/${g.group_id}`, { cookie: stranger }), params(g.group_id)))
        .status,
    ).toBe(404);
    // A guest can't preview.
    expect(
      (
        await preview(
          req(`/api/groups/${g.group_id}/preview`, { method: "POST", body: {}, cookie: guest }),
          params(g.group_id),
        )
      ).status,
    ).toBe(403);
  });

  it("host previews and places through the normal confirmation", async () => {
    const owner = await host();
    const g = await newGroup(owner);
    const guest = (await joinAs(g.share_token, "Bo")).headers.get("set-cookie")!.split(";")[0]!;
    await items(
      req(`/api/groups/${g.group_id}/items`, {
        method: "POST",
        body: { dish_id: "D0006", quantity: 1 },
        cookie: guest,
      }),
      params(g.group_id),
    );
    const p = await preview(
      req(`/api/groups/${g.group_id}/preview`, { method: "POST", body: {}, cookie: owner }),
      params(g.group_id),
    );
    expect(p.status).toBe(200);
    const { confirmation_id } = (await p.json()) as { confirmation_id: string };
    const bad = await place(
      req(`/api/groups/${g.group_id}/place`, {
        method: "POST",
        body: { confirmation_id: "0".repeat(32) },
        cookie: owner,
      }),
      params(g.group_id),
    );
    expect(bad.status).toBe(404);
    const ok = await place(
      req(`/api/groups/${g.group_id}/place`, {
        method: "POST",
        body: { confirmation_id },
        cookie: owner,
      }),
      params(g.group_id),
    );
    expect(ok.status).toBe(201);
  });

  it("requires a JSON content type (CSRF guard) and rate-limits joins per IP", async () => {
    const owner = await host();
    const g = await newGroup(owner);
    const form = new NextRequest("http://localhost/api/groups/join", {
      method: "POST",
      headers: { "content-type": "text/plain", "x-forwarded-for": "10.7.7.7" },
      body: JSON.stringify({ token: g.share_token, name: "X", diet: "veg" }),
    });
    expect((await join(form)).status).toBe(415);

    const statuses: number[] = [];
    for (let i = 0; i < 21; i++)
      statuses.push((await joinAs("bad-token", `X${i}`, "10.6.6.6")).status);
    expect(statuses.slice(0, 20).every((s) => s === 404)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
