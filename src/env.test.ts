import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const SECRET = "x".repeat(32);

describe("parseEnv", () => {
  it("applies defaults when optional vars are missing or empty", () => {
    const env = parseEnv({ NODE_ENV: "test", DATABASE_URL: "", SIM_SPEED: "" });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.LLM_PROVIDER).toBe("google");
    expect(env.LLM_MODEL).toBe("gemini-3.5-flash-lite");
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
});
