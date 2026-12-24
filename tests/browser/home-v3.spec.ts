import { expect, test, type Page } from "@playwright/test";

/** Redesign v3 phase 5: Home (maroon hero, time-of-day band) and the restaurant page. */

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`home${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("600");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page).toHaveURL(/\/$/);
}

test("home: time-of-day band adds a real dish straight to the cart; no Order again yet", async ({
  page,
}) => {
  await signUp(page);
  const band = page.getByTestId("suggestions");
  await expect(band).toBeVisible();
  await expect(band.getByTestId("suggestions-headline")).toContainText("in Bengaluru");
  await expect(page.getByTestId("order-again")).toHaveCount(0);
  await band.getByRole("button", { name: /^Add / }).first().click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  // The hero's Genie link has no sparkle icon: the tiffin mark stands for Genie.
  const genie = page.getByRole("link", { name: "Not sure? Ask Genie" });
  await expect(genie).toBeVisible();
  await expect(genie.getByTestId("tiffin-mark")).toHaveCount(1);
});

test("restaurant: grouped actions, same-named dishes told apart by real data", async ({ page }) => {
  await signUp(page);
  await page.goto("/restaurants/R001");
  const actions = page.getByTestId("menu-actions");
  await expect(actions.getByRole("link", { name: "Ask Genie" })).toBeVisible();
  const variants = page.getByTestId("menu-allowed").getByTestId("dish-variant");
  expect(await variants.count()).toBeGreaterThan(1);
  await expect(variants.first()).toHaveText(/^Version 1 of 2/);
  // The two versions sit next to each other.
  const rows = page.getByTestId("menu-allowed").getByTestId("dish-row");
  const firstVariantRow = rows.filter({ has: page.getByText(/^Version 1 of 2/) }).first();
  const name = await firstVariantRow.locator("span.font-semibold").first().textContent();
  const next = firstVariantRow.locator("xpath=following-sibling::li[1]");
  await expect(next.locator("span.font-semibold").first()).toHaveText(name!);
  await expect(next.getByTestId("dish-variant")).toHaveText(/^Version 2 of 2/);
});
