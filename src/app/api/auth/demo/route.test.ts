import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT } from "@/lib/demo-account";
import { getDb } from "@/server/db/client";
import { ensureDemoAccount } from "@/server/services/demo-account";
import { GET as me } from "../../me/route";
import { POST as demo } from "./route";

let ip = 0;
const req = (type = "application/json", cookie?: string) =>
  new NextRequest("http://localhost/api/auth/demo", {
    method: "POST",
    headers: {
      "x-forwarded-for": `10.9.0.${++ip}`,
      ...(type ? { "content-type": type } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: "{}",
  });

beforeAll(async () => {
  await getDb();
});

describe("POST /api/auth/demo", () => {
  it("says the demo isn't set up when the account doesn't exist, and creates nothing", async () => {
    const res = await demo(req());
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("DEMO_UNAVAILABLE");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a non-JSON request (CSRF guard)", async () => {
    expect((await demo(req("text/plain"))).status).toBe(415);
  });

  it("signs in as the demo account when it exists", async () => {
    await ensureDemoAccount(await getDb());
    const res = await demo(req());
    expect(res.status).toBe(200);
    const cookie = /twiggy_session=([^;]*)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
    expect(cookie).toBeTruthy();
    const who = await me(
      new NextRequest("http://localhost/api/me", {
        headers: { cookie: `twiggy_session=${cookie}` },
      }),
    );
    expect(((await who.json()) as { user: { email: string } }).user.email).toBe(DEMO_ACCOUNT.email);
  });
});
