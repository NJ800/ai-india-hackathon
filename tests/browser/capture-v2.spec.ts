import { expect, test, type Page } from "@playwright/test";

/**
 * Design v2 "after" screenshots → design/v2/after/{page}-{desktop|mobile}-{light|dark}.jpg,
 * named like design/v2/before/. Not a check: runs only with CAPTURE=1
 * (`CAPTURE=1 pnpm test:browser tests/browser/capture-v2.spec.ts`), against the
 * local test server with the scripted model. Reduced motion keeps frames still.
 */
test.skip(!process.env.CAPTURE, "screenshots only: set CAPTURE=1");
test.use({ reducedMotion: "reduce" });

const OUT = "design/v2/after";

async function shot(page: Page, name: string, size: string, theme: string) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}-${size}-${theme}.jpg`, quality: 82 });
}

async function say(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

for (const size of ["desktop", "mobile"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`after shots: ${size} ${theme}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(
        size === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 },
      );
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);

      await page.goto("/login");
      await shot(page, "login", size, theme);

      await page.getByRole("tab", { name: "Create account" }).click();
      await page
        .getByLabel("Email")
        .fill(`cap${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
      await page.getByLabel("Password").fill("correct horse battery");
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByLabel("Diet").selectOption("veg");
      await page.getByLabel("Peanut").check();
      await page.getByLabel("City").selectOption("Bengaluru");
      await page.getByLabel("Budget per order (₹)").fill("5000");
      await page.getByRole("button", { name: "Create account" }).last().click();
      await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
      await expect(page.getByTestId("restaurant-row").first().locator("img")).toBeVisible();
      await shot(page, "home", size, theme);

      await page.goto("/restaurants/R001");
      await page
        .locator('[data-testid="dish-row"][data-dish="D0001"]')
        .getByRole("button", { name: /^Add / })
        .click();
      await expect(page.getByTestId("menu-cart-bar")).toBeVisible();
      await shot(page, "menu", size, theme);

      await page.goto("/cart");
      await expect(page.getByRole("button", { name: "Review order" })).toBeVisible();
      await shot(page, "cart", size, theme);

      await page.goto("/genie");
      await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
      await shot(page, "genie-empty", size, theme);
      await say(page, "add D0001");
      await say(page, "preview");
      await expect(page.getByTestId("confirm-card").last()).toBeVisible();
      await page.getByTestId("confirm-card").last().scrollIntoViewIfNeeded();
      await shot(page, "genie-confirm", size, theme);
      await say(page, "yes");
      await expect(page.getByTestId("confirm-card").last()).toHaveAttribute("data-state", "placed");
      await page.getByTestId("placed-note").last().scrollIntoViewIfNeeded();
      await shot(page, "genie-placed", size, theme);

      await page.goto("/orders");
      await page.getByTestId("order-list").getByRole("link").first().click();
      await expect(page.getByTestId("route-map")).toBeVisible();
      await shot(page, "tracking", size, theme);

      await page.goto("/evals");
      await shot(page, "evals", size, theme);
    });
  }
}
