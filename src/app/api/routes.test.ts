import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { resolveMcpToken } from "@/server/services/tokens";
import { POST as login } from "./auth/login/route";
import { POST as logout } from "./auth/logout/route";
import { POST as signup } from "./auth/signup/route";
import { POST as evalToken } from "./eval/token/route";
import { GET as me, PUT as updateMe } from "./me/route";
import { DELETE as revokeTokens, POST as issueToken } from "./tokens/route";

let ipCounter = 0;
/** Each test uses its own client IP so rate limits don't leak between tests. */
function req(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    raw?: string;
    cookie?: string;
    ip?: string;
    type?: string;
  } = {},
) {
  const headers: Record<string, string> = {
    "x-forwarded-for": init.ip ?? `10.0.0.${++ipCounter}`,
  };
  const type = init.type ?? "application/json";
  if (type) headers["content-type"] = type;
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(`http://localhost${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
}

function sessionCookie(res: Response): string {
  const set = res.headers.get("set-cookie") ?? "";
  const m = /twiggy_session=([^;]*)/.exec(set);
  if (!m?.[1]) throw new Error("no session cookie");
  return `twiggy_session=${m[1]}`;
}

beforeAll(async () => {
  await getDb();
});

describe("POST /api/eval/token (frozen contract)", () => {
  it("returns exactly {token} for the documented body, and the token resolves to a new user", async () => {
    const res = await evalToken(
      req("/api/eval/token", {
        body: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["token"]);
    expect(typeof body.token).toBe("string");
    expect(await resolveMcpToken(await getDb(), body.token as string)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each(["veg", "jain", "eggetarian", "nonveg"])("accepts diet %s", async (diet) => {
    const res = await evalToken(
      req("/api/eval/token", { body: { diet, allergens: [], city: "Pune" } }),
    );
    expect(res.status).toBe(200);
  });

  it("works without a Content-Type header and without budget/allergens", async () => {
    const res = await evalToken(
      req("/api/eval/token", { raw: JSON.stringify({ diet: "nonveg", city: "Delhi" }), type: "" }),
    );
    expect(res.status).toBe(200);
  });

  it("mints a different user every call", async () => {
    const body = { diet: "veg", allergens: [], city: "Mumbai", budget: 300 };
    const a = (await (await evalToken(req("/api/eval/token", { body }))).json()) as {
      token: string;
    };
    const b = (await (await evalToken(req("/api/eval/token", { body }))).json()) as {
      token: string;
    };
    const db = await getDb();
    expect(await resolveMcpToken(db, a.token)).not.toBe(await resolveMcpToken(db, b.token));
  });

  it.each([
    ["invalid JSON", { raw: "{not json" }],
    ["empty body", { raw: "" }],
    ["array body", { body: [] }],
    ["unknown diet", { body: { diet: "vegan", allergens: [], city: "Pune" } }],
    ["unknown allergen", { body: { diet: "veg", allergens: ["sesame"], city: "Pune" } }],
    ["unknown city", { body: { diet: "veg", allergens: [], city: "Atlantis" } }],
    ["negative budget", { body: { diet: "veg", allergens: [], city: "Pune", budget: -5 } }],
    ["budget as string", { body: { diet: "veg", allergens: [], city: "Pune", budget: "500" } }],
  ])("400 on %s with a structured error", async (_n, init) => {
    const res = await evalToken(req("/api/eval/token", init));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; message: string; details: unknown };
    expect(body.code).toMatch(/^(INVALID_JSON|VALIDATION_ERROR)$/);
    expect(typeof body.message).toBe("string");
    expect(body).toHaveProperty("details");
  });

  it("413 on an oversized body", async () => {
    const res = await evalToken(req("/api/eval/token", { raw: "x".repeat(20_000) }));
    expect(res.status).toBe(413);
  });

  it("rate-limits one IP with 429 + Retry-After, without affecting other IPs", async () => {
    const ip = "203.0.113.9";
    let last: Response | undefined;
    for (let i = 0; i < 121; i++) last = await evalToken(req("/api/eval/token", { ip, raw: "{" }));
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await last!.json()) as { code: string }).code).toBe("RATE_LIMITED");
    const other = await evalToken(req("/api/eval/token", { raw: "{" }));
    expect(other.status).toBe(400);
  });
});

describe("auth routes", () => {
  const profile = { diet: "veg", allergens: [], city: "Pune" };

  it("signup sets an httpOnly SameSite=Lax session; /api/me returns only that user", async () => {
    const res = await signup(
      req("/api/auth/signup", {
        body: { email: "r1@example.com", password: "password1", ...profile },
      }),
    );
    expect(res.status).toBe(201);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    const body = (await res.json()) as { user: Record<string, unknown> };
    expect(body.user).not.toHaveProperty("passwordHash");

    const meRes = await me(req("/api/me", { method: "GET", cookie: sessionCookie(res) }));
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { user: { email: string } }).user.email).toBe("r1@example.com");
  });

  it("login works; wrong password is 401 INVALID_CREDENTIALS", async () => {
    await signup(
      req("/api/auth/signup", {
        body: { email: "r2@example.com", password: "password1", ...profile },
      }),
    );
    const ok = await login(
      req("/api/auth/login", { body: { email: "r2@example.com", password: "password1" } }),
    );
    expect(ok.status).toBe(200);
    expect(sessionCookie(ok)).toMatch(/^twiggy_session=.+/);
    const bad = await login(
      req("/api/auth/login", { body: { email: "r2@example.com", password: "wrong-pass" } }),
    );
    expect(bad.status).toBe(401);
    expect(((await bad.json()) as { code: string }).code).toBe("INVALID_CREDENTIALS");
  });

  it("duplicate signup is 409 EMAIL_TAKEN", async () => {
    const body = { email: "r3@example.com", password: "password1", ...profile };
    await signup(req("/api/auth/signup", { body }));
    const res = await signup(req("/api/auth/signup", { body }));
    expect(res.status).toBe(409);
  });

  it("cookie routes reject non-JSON content types (CSRF via form post)", async () => {
    const res = await login(
      req("/api/auth/login", {
        raw: "email=a@b.co&password=x",
        type: "application/x-www-form-urlencoded",
      }),
    );
    expect(res.status).toBe(415);
  });

  it("protected routes are 401 without a session or with a forged one", async () => {
    expect((await me(req("/api/me", { method: "GET" }))).status).toBe(401);
    expect(
      (
        await me(
          req("/api/me", { method: "GET", cookie: "twiggy_session=eyJhbGciOiJub25lIn0.e30." }),
        )
      ).status,
    ).toBe(401);
    expect((await issueToken(req("/api/tokens"))).status).toBe(401);
  });

  it("PUT /api/me changes only the caller's profile (isolation)", async () => {
    const a = await signup(
      req("/api/auth/signup", {
        body: { email: "iso-a@example.com", password: "password1", ...profile },
      }),
    );
    const b = await signup(
      req("/api/auth/signup", {
        body: { email: "iso-b@example.com", password: "password1", ...profile },
      }),
    );
    const put = await updateMe(
      req("/api/me", {
        method: "PUT",
        cookie: sessionCookie(a),
        body: { diet: "nonveg", allergens: ["egg"], city: "Chennai", budget: 900, id: "ignored" },
      }),
    );
    expect(put.status).toBe(200);
    const bMe = (await (
      await me(req("/api/me", { method: "GET", cookie: sessionCookie(b) }))
    ).json()) as {
      user: { diet: string; city: string; email: string };
    };
    expect(bMe.user).toMatchObject({ diet: "veg", city: "Pune", email: "iso-b@example.com" });
  });

  it("POST /api/tokens issues an MCP token bound to the session user", async () => {
    const res = await signup(
      req("/api/auth/signup", {
        body: { email: "tok@example.com", password: "password1", ...profile },
      }),
    );
    const { user } = (await res.json()) as { user: { id: string } };
    const t = await issueToken(req("/api/tokens", { cookie: sessionCookie(res) }));
    expect(t.status).toBe(201);
    const { token } = (await t.json()) as { token: string };
    expect(await resolveMcpToken(await getDb(), token)).toBe(user.id);
  });

  it("logout clears the cookie", async () => {
    const res = await logout(req("/api/auth/logout"));
    expect(res.headers.get("set-cookie")).toMatch(/twiggy_session=;.*Max-Age=0/i);
  });

  it("logout invalidates the old session cookie server-side (stolen cookie is useless)", async () => {
    const res = await signup(
      req("/api/auth/signup", {
        body: { email: "lo@example.com", password: "password1", ...profile },
      }),
    );
    const cookie = sessionCookie(res);
    expect((await me(req("/api/me", { method: "GET", cookie }))).status).toBe(200);
    await logout(req("/api/auth/logout", { cookie }));
    expect((await me(req("/api/me", { method: "GET", cookie }))).status).toBe(401);
    // Logging in again yields a fresh, working session.
    const again = await login(
      req("/api/auth/login", { body: { email: "lo@example.com", password: "password1" } }),
    );
    expect((await me(req("/api/me", { method: "GET", cookie: sessionCookie(again) }))).status).toBe(
      200,
    );
  });

  it("DELETE /api/tokens revokes all of the caller's MCP tokens, not other users'", async () => {
    const a = await signup(
      req("/api/auth/signup", {
        body: { email: "rv-a@example.com", password: "password1", ...profile },
      }),
    );
    const b = await signup(
      req("/api/auth/signup", {
        body: { email: "rv-b@example.com", password: "password1", ...profile },
      }),
    );
    const mint = async (r: Response) =>
      (
        (await (await issueToken(req("/api/tokens", { cookie: sessionCookie(r) }))).json()) as {
          token: string;
        }
      ).token;
    const ta = await mint(a);
    const tb = await mint(b);
    const del = await revokeTokens(
      req("/api/tokens", { method: "DELETE", cookie: sessionCookie(a) }),
    );
    expect(del.status).toBe(200);
    expect(((await del.json()) as { revoked: number }).revoked).toBe(1);
    const db = await getDb();
    expect(await resolveMcpToken(db, ta)).toBeNull();
    expect(await resolveMcpToken(db, tb)).not.toBeNull();
  });

  it("login is also rate-limited per email across IPs", async () => {
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) {
      last = await login(
        req("/api/auth/login", { body: { email: "victim@example.com", password: "guess-" + i } }),
      );
    }
    expect(last!.status).toBe(429);
  });

  it.each(["text/plain; charset=application/json", "application/jsonx", "text/plain"])(
    "cookie routes reject Content-Type %j",
    async (type) => {
      const res = await login(
        req("/api/auth/login", { raw: JSON.stringify({ email: "a@b.co", password: "x" }), type }),
      );
      expect(res.status).toBe(415);
    },
  );

  it("accepts application/json with a charset parameter", async () => {
    const res = await login(
      req("/api/auth/login", {
        raw: JSON.stringify({ email: "nobody@example.com", password: "password1" }),
        type: "Application/JSON; charset=utf-8",
      }),
    );
    expect(res.status).toBe(401);
  });
});
