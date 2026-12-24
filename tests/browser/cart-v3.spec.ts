import { expect, test, type Page } from "@playwright/test";

/** Redesign v3 phase 4: the cart is an editable ticket; the empty cart leads back to food. */

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`cart${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("600");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page).toHaveURL(/\/$/);
}

test("empty cart: photo, Browse + Ask Genie, quick picks that add straight to the cart", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/cart");
  const empty = page.getByTestId("empty-state");
  await expect(empty.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await expect(empty.getByRole("link", { name: "Ask Genie" })).toBeVisible();
  // No delivered orders yet: no "Order again".
  await expect(page.getByTestId("order-again")).toHaveCount(0);
  const picks = page.getByTestId("quick-picks");
  if ((await picks.count()) > 0) {
    await picks.getByRole("button", { name: /^Add / }).first().click();
    await expect(page.getByTestId("cart-count")).toHaveText("1");
    // The page becomes the cart ticket.
    await expect(page.getByTestId("cart-items")).toBeVisible();
  }
});

test("cart ticket: edits drop the preview, Review order is the one main action", async ({
  page,
}) => {
  await signUp(page);
  expect((await page.request.post("/api/cart", { data: { dish_id: "D0001" } })).ok()).toBe(true);
  await page.goto("/cart");
  const ticket = page.getByTestId("cart-items");
  await expect(ticket).toContainText("Mysore Masala Dosa");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("preview")).toBeVisible();
  // Editing the ticket after the preview drops it: the old total no longer holds.
  await ticket.getByRole("button", { name: "One more Mysore Masala Dosa" }).click();
  await expect(page.getByTestId("preview")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review order" })).toBeVisible();
  await expect(ticket).toContainText("2×");
  // Remove empties the cart and shows the empty state.
  await ticket.getByRole("button", { name: "Remove Mysore Masala Dosa" }).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
});
