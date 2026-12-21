import { describe, expect, it } from "vitest";
import { isOpenAt, restaurantIsOpen } from "./hours";

/** A UTC Date for the given IST wall-clock time (IST = UTC+05:30). */
const ist = (hhmm: string, day = "2026-12-22") => new Date(`${day}T${hhmm}:00+05:30`);

describe("isOpenAt (IST)", () => {
  it.each([
    ["09:59", false],
    ["10:00", true], // opens at the exact hour
    ["15:30", true],
    ["22:59", true],
    ["23:00", false], // closed at the exact closing time
    ["23:30", false],
    ["00:00", false],
  ])("10:00-23:00 at %s IST → %s", (t, open) => {
    expect(isOpenAt("10:00-23:00", ist(t))).toBe(open);
  });

  it.each([
    ["17:59", false],
    ["18:00", true],
    ["23:59", true],
    ["00:00", true], // after midnight, still open
    ["01:59", true],
    ["02:00", false],
    ["12:00", false],
  ])("18:00-02:00 (crosses midnight) at %s IST → %s", (t, open) => {
    expect(isOpenAt("18:00-02:00", ist(t))).toBe(open);
  });

  it("uses IST, not the server's or UTC clock", () => {
    // 04:45 UTC = 10:15 IST → open; a UTC-based check would say closed.
    expect(isOpenAt("10:00-23:00", new Date("2026-12-22T04:45:00Z"))).toBe(true);
  });

  it("fails closed on malformed or zero-length hours", () => {
    expect(isOpenAt("garbage", ist("12:00"))).toBe(false);
    expect(isOpenAt("10:00-10:00", ist("10:00"))).toBe(false);
    expect(isOpenAt("25:00-26:00", ist("12:00"))).toBe(false);
  });
});

describe("restaurantIsOpen", () => {
  const r = { isOpen: true, openHours: "10:00-23:00" };

  it("is_open=false always means closed", () => {
    expect(restaurantIsOpen({ ...r, isOpen: false }, ist("12:00"), false)).toBe(false);
    expect(restaurantIsOpen({ ...r, isOpen: false }, ist("12:00"), true)).toBe(false);
  });

  it("hours are ignored unless enforcement is on", () => {
    expect(restaurantIsOpen(r, ist("03:00"), false)).toBe(true);
    expect(restaurantIsOpen(r, ist("03:00"), true)).toBe(false);
    expect(restaurantIsOpen(r, ist("12:00"), true)).toBe(true);
  });
});
