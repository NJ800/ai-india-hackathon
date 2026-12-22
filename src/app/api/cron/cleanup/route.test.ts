import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const SECRET = "c".repeat(40);

/** env() is cached per module graph, so each case loads the route fresh with its own env. */
async function call(env: { CRON_SECRET?: string }, authorization?: string) {
  vi.resetModules();
  vi.stubEnv("CRON_SECRET", env.CRON_SECRET ?? "");
  const { GET } = await import("./route");
  return GET(
    new NextRequest("http://localhost/api/cron/cleanup", {
      headers: authorization ? { authorization } : {},
    }),
  );
}

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/cron/cleanup", () => {
  it("runs with the right bearer secret", async () => {
    const res = await call({ CRON_SECRET: SECRET }, `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deleted: expect.any(Number),
      refunds_retried: 0,
      payments: { settled: 0, refunded: 0, expired: 0 },
    });
  });

  it("401 without, or with a wrong or near-miss secret", async () => {
    for (const auth of [
      undefined,
      `Bearer ${SECRET}x`,
      `Bearer ${"d".repeat(40)}`,
      SECRET,
      "Bearer ",
    ]) {
      const res = await call({ CRON_SECRET: SECRET }, auth);
      expect(res.status).toBe(401);
      expect(((await res.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
    }
  });

  it("fails closed when CRON_SECRET isn't configured, even with 'Bearer ' + empty", async () => {
    expect((await call({}, "Bearer ")).status).toBe(401);
    expect((await call({}, "Bearer undefined")).status).toBe(401);
  });
});
