import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const SECRET = "x".repeat(32);

describe("parseEnv", () => {
  it("applies defaults when optional vars are missing or empty", () => {
    const env = parseEnv({ NODE_ENV: "test", DATABASE_URL: "", SIM_SPEED: "" });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.LLM_PROVIDER).toBe("google");
    expect(env.LLM_MODEL).toBe("gemini-3.5-flash-lite");
    expect(env.LLM_FALLBACK_MODEL).toBe("openai/gpt-oss-120b");
    expect(env.GOOGLE_GENERATIVE_AI_API_KEY_2).toBeUndefined();
    expect(env.GOOGLE_GENERATIVE_AI_API_KEY_3).toBeUndefined();
    expect(env.SIM_SPEED).toBe(1);
    expect(env.ENFORCE_OPEN_HOURS).toBe(false);
    expect(env.EVAL_TOKEN_ENABLED).toBe(true);
    expect(env.ETA_SPEED_KMPH).toBe(20);
    expect(env.ETA_PICKUP_BUFFER_MIN).toBe(5);
  });

  it("parses explicit values", () => {
    const env = parseEnv({
      NODE_ENV: "production",
      AUTH_SECRET: SECRET,
      DATABASE_URL: "postgres://u:p@host/db",
      LLM_PROVIDER: "groq",
      SIM_SPEED: "10",
      ENFORCE_OPEN_HOURS: "true",
      EVAL_TOKEN_ENABLED: "false",
    });
    expect(env.LLM_PROVIDER).toBe("groq");
    expect(env.SIM_SPEED).toBe(10);
    expect(env.ENFORCE_OPEN_HOURS).toBe(true);
    expect(env.EVAL_TOKEN_ENABLED).toBe(false);
  });

  it("requires AUTH_SECRET in production", () => {
    expect(() => parseEnv({ NODE_ENV: "production" })).toThrow(/AUTH_SECRET/);
  });

  it("requires an https APP_URL in production", () => {
    const secret = "x".repeat(32);
    expect(() =>
      parseEnv({ NODE_ENV: "production", AUTH_SECRET: secret, APP_URL: "http://twiggy.app" }),
    ).toThrow(/APP_URL/);
    expect(
      parseEnv({ NODE_ENV: "production", AUTH_SECRET: secret, APP_URL: "https://twiggy.app" })
        .APP_URL,
    ).toBe("https://twiggy.app");
    expect(parseEnv({ APP_URL: "http://localhost:3000" }).APP_URL).toBe("http://localhost:3000");
    // Local `next start` runs in production mode: plain http to localhost only.
    const local = { NODE_ENV: "production", AUTH_SECRET: secret, APP_URL: "http://localhost:3210" };
    expect(parseEnv(local).APP_URL).toBe("http://localhost:3210");
    expect(() => parseEnv({ ...local, APP_URL: "http://localhost.evil.com" })).toThrow(/APP_URL/);
  });

  it("refuses the scripted test model in production, allows it elsewhere", () => {
    const secret = "x".repeat(32);
    expect(() =>
      parseEnv({ NODE_ENV: "production", AUTH_SECRET: secret, LLM_PROVIDER: "script" }),
    ).toThrow(/LLM_PROVIDER/);
    expect(parseEnv({ NODE_ENV: "test", LLM_PROVIDER: "script" }).LLM_PROVIDER).toBe("script");
  });

  it("rejects a short AUTH_SECRET, bad provider, bad booleans and non-positive speed", () => {
    expect(() => parseEnv({ AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
    expect(() => parseEnv({ LLM_PROVIDER: "openai" })).toThrow(/LLM_PROVIDER/);
    expect(() => parseEnv({ ENFORCE_OPEN_HOURS: "yes" })).toThrow(/ENFORCE_OPEN_HOURS/);
    expect(() => parseEnv({ SIM_SPEED: "0" })).toThrow(/SIM_SPEED/);
  });

  it("never includes secret values in error messages", () => {
    const secret = "super-secret-but-short";
    expect(() => parseEnv({ AUTH_SECRET: secret })).toThrow();
    try {
      parseEnv({ AUTH_SECRET: secret });
    } catch (e) {
      expect(String(e)).not.toContain(secret);
    }
  });

  it("accepts only Razorpay test-mode keys, set as a pair, and never echoes them", () => {
    const ok = parseEnv({ RAZORPAY_KEY_ID: "rzp_test_Abc123", RAZORPAY_KEY_SECRET: "s3cret" });
    expect(ok.RAZORPAY_KEY_ID).toBe("rzp_test_Abc123");
    expect(parseEnv({}).RAZORPAY_KEY_ID).toBeUndefined();
    expect(
      parseEnv({ RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "" }).RAZORPAY_KEY_ID,
    ).toBeUndefined();
    const live = "rzp_live_Real999";
    let msg = "";
    try {
      parseEnv({ RAZORPAY_KEY_ID: live, RAZORPAY_KEY_SECRET: "x" });
    } catch (e) {
      msg = String(e);
    }
    expect(msg).toMatch(/RAZORPAY_KEY_ID: only Razorpay test-mode keys/);
    expect(msg).not.toContain(live);
    expect(() => parseEnv({ RAZORPAY_KEY_ID: "rzp_test_Abc123" })).toThrow(/set together/);
    expect(() => parseEnv({ RAZORPAY_KEY_SECRET: "lonely-secret" })).toThrow(/set together/);
  });

  it("requires the webhook secret in production when online payment is on", () => {
    const base = { NODE_ENV: "production", AUTH_SECRET: "x".repeat(32) };
    const keys = { RAZORPAY_KEY_ID: "rzp_test_A1", RAZORPAY_KEY_SECRET: "s" };
    expect(() => parseEnv({ ...base, ...keys })).toThrow(/RAZORPAY_WEBHOOK_SECRET/);
    expect(parseEnv({ ...base, ...keys, RAZORPAY_WEBHOOK_SECRET: "w" }).RAZORPAY_KEY_ID).toBe(
      "rzp_test_A1",
    );
    expect(parseEnv({ ...keys }).RAZORPAY_KEY_ID).toBe("rzp_test_A1"); // optional locally
  });
});
