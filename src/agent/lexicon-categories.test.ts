import { describe, expect, it } from "vitest";
import { conversationLimits } from "./limits";
import { requestAllergens } from "./lexicon";
import { understand } from "./understand";

/** Brief 2 §4: each lexicon category maps to structured filters, never guessed. */
describe("lexicon categories", () => {
  it.each([
    ["bhook lagi hai", "heavy"],
    ["bahut bhook", "heavy"],
    ["pet bhar ke", "heavy"],
    ["kuch halka", "light"],
    ["light", "light"],
    ["comfort food", "comfort"],
    ["ghar jaisa khana", "comfort"],
    ["kuch meetha", "sweet"],
    ["nashta", "snack"],
    ["breakfast", "breakfast"],
    ["chai ke saath", "snack"],
    ["dopahar ka khana", "lunch"],
    ["lunch", "lunch"],
    ["raat ka khana", "dinner"],
    ["late night", "late_night"],
  ])("mood / meal: %s → %s", (text, mood) => expect(understand(text).mood).toBe(mood));

  it.each([
    ["teekha", "up"],
    ["mirchi", "up"],
    ["masaledar", "up"],
    ["chatpata", "up"],
    ["kam teekha", "down"],
    ["mild", "down"],
    ["teekha nahi", "down"], // negation: lower, never higher
    ["not spicy", "down"],
  ])("taste: %s → spice %s", (text, spice) => expect(understand(text).spice).toBe(spice));

  it.each([
    ["khatta", "Street Food"],
    ["chatpata", "Street Food"],
    ["kuch meetha", "Desserts"],
  ])("taste → a category that exists: %s → %s", (text, cuisine) =>
    expect(understand(text).cuisine).toBe(cuisine),
  );

  it.each([
    ["₹300 tak", 300],
    ["300 ke andar", 300],
    ["under 300", 300],
  ])("budget: %s → cap %s", (text, cap) => expect(understand(text).priceCap).toBe(cap));

  it("budget: sasta / kam paise → cheaper; jitna bhi → no price limit", () => {
    expect(understand("sasta").price).toBe("down");
    expect(understand("kam paise").price).toBe("down");
    const user = (text: string) => ({
      id: text,
      role: "user" as const,
      parts: [{ type: "text" as const, text }],
    });
    expect(
      conversationLimits([user("300 ke andar"), user("jitna bhi, koi baat nahi")]).priceCap,
    ).toBeNull();
  });

  it.each([
    ["jaldi", true],
    ["abhi chahiye", true],
  ])("speed: %s", (text, speed) => expect(understand(text).speed).toBe(speed));
  it("speed: 30 min mein → max ETA 30", () => expect(understand("30 min mein").maxEta).toBe(30));

  it.each([
    ["bina pyaaz lahsun", "jain"],
    ["no onion garlic", "jain"],
    ["non-veg nahi", "veg"],
  ])("diet (can only add restrictions): %s → %s", (text, diet) =>
    expect(understand(text).dietStricter).toBe(diet),
  );

  it.each([
    ["anda nahi", "egg"],
    ["no egg", "egg"],
    ["moongphali nahi", "peanut"],
    ["doodh nahi", "dairy"],
    ["dahi nahi", "dairy"],
    ["ghee nahi", "dairy"],
    ["paneer nahi", "dairy"],
    ["kaju nahi", "tree_nut"],
    ["badam nahi", "tree_nut"],
    ["gehun nahi", "gluten"],
    ["maida nahi", "gluten"],
    ["soya nahi", "soy"],
  ])("allergen: %s → %s", (text, allergen) => expect(requestAllergens([text])).toContain(allergen));

  it("unknown words are left to the model, never guessed into filters", () => {
    const u = understand("kuch zabardast sa");
    expect([u.mood, u.cuisine, u.spice, u.priceCap, u.dishes.length]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      0,
    ]);
    expect(requestAllergens(["til nahi"])).toEqual([]); // no sesame in our data: a note, not a filter
  });

  it("fillers are ignored", () => {
    expect(understand("yaar bhai please kuch teekha na").spice).toBe("up");
  });
});
