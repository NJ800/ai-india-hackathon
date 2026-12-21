import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { SESSION_TTL_S, signSession, verifySession } from "./session";

const uid = "3f1c2a7e-8b4d-4c1e-9a2b-1d2e3f4a5b6c";

describe("session JWT", () => {
  it("round-trips the user id and session version", async () => {
    expect(await verifySession(await signSession(uid, 3))).toEqual({
      userId: uid,
      sessionVersion: 3,
    });
  });

  it("rejects a tampered token", async () => {
    const jwt = await signSession(uid, 0);
    const [h, p, s] = jwt.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, "base64url").toString()), sub: "x" }),
    ).toString("base64url");
    expect(await verifySession(`${h}.${forged}.${s}`)).toBeNull();
  });

  it("rejects a token signed with another key", async () => {
    const other = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(uid)
      .setIssuer("twiggy")
      .setAudience("twiggy-web")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("x".repeat(32)));
    expect(await verifySession(other)).toBeNull();
  });

  it("expires after the TTL", async () => {
    const issued = new Date("2026-01-01T00:00:00Z");
    const jwt = await signSession(uid, 0, issued);
    expect(
      await verifySession(jwt, new Date(issued.getTime() + (SESSION_TTL_S - 1) * 1000)),
    ).toEqual({ userId: uid, sessionVersion: 0 });
    expect(
      await verifySession(jwt, new Date(issued.getTime() + (SESSION_TTL_S + 1) * 1000)),
    ).toBeNull();
  });

  it.each(["", "garbage", "a.b.c", undefined])("rejects %j", async (bad) => {
    expect(await verifySession(bad)).toBeNull();
  });
});
