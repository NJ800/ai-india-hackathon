import { describe, expect, it } from "vitest";
import { plural } from "./plural";

describe("plural", () => {
  it("uses the singular only for exactly one", () => {
    expect(plural(1, "restaurant")).toBe("1 restaurant");
    expect(plural(2, "restaurant")).toBe("2 restaurants");
    expect(plural(0, "restaurant")).toBe("0 restaurants");
  });
  it("takes an irregular plural", () => {
    expect(plural(1, "dish", "dishes")).toBe("1 dish");
    expect(plural(3, "dish", "dishes")).toBe("3 dishes");
  });
});
