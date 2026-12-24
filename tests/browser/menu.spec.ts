import { expect, test, type Page } from "@playwright/test";

/** Design v2 menu: photos on available dishes only, and a docked cart bar that never covers anything. */

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`menu${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("Peanut").check();
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("600");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
}

test("available dishes have a photo, blocked dishes have none", async ({ page }) => {
  await signUp(page);
  await page.goto("/restaurants/R001");
  const allowed = page.getByTestId("menu-allowed").getByTestId("dish-row");
  await expect(allowed.first()).toBeVisible();
  const count = await allowed.count();
  expect(count).toBeGreaterThan(0);
  await expect(page.getByTestId("menu-allowed").locator("img")).toHaveCount(count);
  await expect(page.getByTestId("menu-blocked").getByTestId("dish-row").first()).toBeVisible();
  await expect(page.getByTestId("menu-blocked").locator("img")).toHaveCount(0);
});

for (const width of [390, 768, 1440]) {
  test(`the docked cart bar never covers a dish or its button at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await signUp(page);
    await page.goto("/restaurants/R001");
    await page.getByTestId("menu-allowed").getByRole("button", { name: /^Add / }).first().click();
    const bar = page.getByTestId("menu-cart-bar");
    await expect(bar).toBeVisible();

    const offenders = await page.evaluate(() => {
      const pill = document.querySelector('[data-testid="menu-cart-bar"] .rounded-full');
      if (!pill) return ["no bar"];
      const b = pill.getBoundingClientRect();
      const hits = (r: DOMRect) =>
        r.bottom > b.top && r.top < b.bottom && r.right > b.left && r.left < b.right;
      const out: string[] = [];
      // Each row (with its price, allergens, why and button), scrolled as far down as the
      // browser puts it for focus or a link: the bottom edge of the screen.
      for (const row of document.querySelectorAll<HTMLElement>('[data-testid="dish-row"]')) {
        row.scrollIntoView({ block: "end", behavior: "instant" });
        if (hits(row.getBoundingClientRect())) out.push(row.dataset.dish ?? "?");
      }
      // The page's very end: the footer credits link is reachable too.
      scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      const credits = [...document.querySelectorAll("footer a")].find((a) =>
        a.textContent?.includes("Photo credits"),
      );
      if (!credits) out.push("no credits link");
      else if (hits(credits.getBoundingClientRect())) out.push("footer credits link");
      return out;
    });
    expect(offenders).toEqual([]);

    // Add buttons stay clickable at the bottom of the screen (nothing intercepts the click).
    const lastAdd = page.getByTestId("menu-allowed").getByRole("button", { name: /^Add / }).last();
    await lastAdd.scrollIntoViewIfNeeded();
    await lastAdd.click({ trial: true });
  });
}

/** Record the view-transition pseudo-elements that animate once the next transition is ready. */
async function watchViewTransition(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __vt: string[] | null };
    w.__vt = null;
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = ((arg: Parameters<typeof start>[0]) => {
      const t = start(arg);
      void t.ready.then(() => {
        w.__vt = document
          .getAnimations()
          .filter((a) => a.playState === "running")
          .map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement ?? "")
          .filter(Boolean);
      });
      return t;
    }) as typeof document.startViewTransition;
  });
}

const openFirstCard = async (page: Page) => {
  const card = page.getByTestId("restaurant-list").getByTestId("restaurant-row").first();
  await expect(card.locator("img")).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/restaurants\/R\d+$/);
  await expect(page.getByTestId("menu-allowed")).toBeVisible();
};

test("home → menu: the card's photo morphs into the menu header photo", async ({ page }) => {
  await signUp(page);
  await watchViewTransition(page);
  await openFirstCard(page);
  const pseudo = await page.waitForFunction(
    () => (window as unknown as { __vt: string[] | null }).__vt,
  );
  const names = (await pseudo.jsonValue()) as string[];
  expect(names.some((n) => /^::view-transition-group\(shot-all-R\d+\)$/.test(n))).toBe(true);
  expect(names.some((n) => n.startsWith("::view-transition-old(shot-all-"))).toBe(true);
  expect(names.some((n) => n.startsWith("::view-transition-new(shot-all-"))).toBe(true);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("home → menu still works, with nothing animating", async ({ page }) => {
    await signUp(page);
    await watchViewTransition(page);
    await openFirstCard(page);
    await page.waitForTimeout(300);
    const names = await page.evaluate(() => (window as unknown as { __vt: string[] | null }).__vt);
    expect(names ?? []).toEqual([]);
  });
});
