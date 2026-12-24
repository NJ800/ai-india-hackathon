import { expect, test, type Page } from "@playwright/test";

/**
 * Group order with two people in separate browser contexts: the host (signed in)
 * and a guest who joins through the share link. Covers live updates, the guest's
 * own allergy, host-only checkout and CART_CHANGED after a late change.
 */

async function signUpHost(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`host${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("5000");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
}

const person = (page: Page, name: string) =>
  page.getByTestId("person").and(page.locator(`[data-name="${name}"]`));
const dish = (page: Page, id: string) =>
  page.locator(`[data-testid="group-dish"][data-dish="${id}"]`);

test("host shares a link; a guest joins and adds within their allergy; host places", async ({
  page,
  browser,
}) => {
  await signUpHost(page);
  await page.goto("/restaurants/R001");
  await page.getByRole("button", { name: "Start a group order" }).click();
  await expect(page).toHaveURL(/\/group\/[0-9a-f-]{36}\.[\w-]+$/);
  const link = await page.getByTestId("copy-link").getAttribute("data-url");
  expect(link).toBeTruthy();
  await dish(page, "D0001").getByRole("button", { name: "Add Mysore Masala Dosa" }).click();
  await expect(person(page, "Host").getByTestId("person-subtotal")).toHaveText("₹343");

  // Guest: a fresh browser with no account.
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto(link!);
  await expect(guest.getByRole("heading", { name: "Join the group order" })).toBeVisible();
  await guest.getByLabel("Your name").fill("Asha");
  await guest.getByLabel("Peanut").check();
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByText("you're Asha")).toBeVisible();

  // Her allergy blocks the peanut dish; she adds idli twice.
  await expect(dish(guest, "D0010")).toContainText("Contains peanut");
  await expect(dish(guest, "D0010").getByRole("button")).toHaveCount(0);
  await dish(guest, "D0005").getByRole("button", { name: "Add Idli Sambar" }).click();
  await guest.getByRole("button", { name: "One more Idli Sambar" }).click();
  await expect(person(guest, "Asha").getByTestId("person-subtotal")).toHaveText("₹572");
  // Guests can't review or place.
  await expect(guest.getByRole("button", { name: "Review order" })).toHaveCount(0);

  // The host sees her line through live updates, then reviews.
  await expect(person(page, "Asha")).toContainText("2× Idli Sambar", { timeout: 10_000 });
  await expect(page.getByTestId("group-subtotal")).toHaveText("₹915");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("group-preview")).toContainText("2× Idli Sambar");

  // Asha changes her order after the review: placing is refused.
  await guest.getByRole("button", { name: "One more Idli Sambar" }).click();
  await expect(person(guest, "Asha").getByTestId("person-subtotal")).toHaveText("₹858");
  await page.getByRole("button", { name: /^Place order/ }).click();
  await expect(page.getByTestId("group-error")).toContainText("Review it again");

  // Fresh review → place → tracking.
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("group-preview")).toContainText("3× Idli Sambar");
  await page.getByRole("button", { name: /^Place order/ }).click();
  // Placing compiles /orders/[id] on first use under next dev: allow for it.
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/, { timeout: 20_000 });

  await expect(guest.getByTestId("group-status")).toHaveText("Ordered", { timeout: 10_000 });
  await guestCtx.close();
});

test("a tampered link is refused", async ({ page }) => {
  await page.goto("/group/00000000-0000-4000-8000-000000000000.forged");
  await expect(page.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
});
