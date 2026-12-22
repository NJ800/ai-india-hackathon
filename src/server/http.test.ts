import { describe, expect, it } from "vitest";
import { signupLimit } from "./http";

describe("signupLimit", () => {
  it("production never allows more than 10 sign-ups per IP per minute", () => {
    expect(signupLimit("production", 200)).toBe(10);
    expect(signupLimit("production", 10)).toBe(10);
    expect(signupLimit("production", 3)).toBe(3);
  });

  it("dev and test servers use the configured value (browser suite signs up per test)", () => {
    expect(signupLimit("development", 200)).toBe(200);
    expect(signupLimit("test", 10)).toBe(10);
  });
});
