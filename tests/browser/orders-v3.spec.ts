import { expect, test, type Page } from "@playwright/test";

/**
 * Redesign v3 phase 3: orders, tracking and the live order bar. Every number on
 * these screens comes from the real order (status, expected time); nothing is
 * a fake timer.
 */

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`ord${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("600");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page).toHaveURL(/\/$/);
}

async function placeOrder(page: Page): Promise<string> {
  expect((await page.request.post("/api/cart", { data: { dish_id: "D0001" } })).ok()).toBe(true);
  const preview = await page.request.post("/api/orders/preview", { data: {} });
  const { confirmation_id } = (await preview.json()) as { confirmation_id: string };
  const placed = await page.request.post("/api/orders", { data: { confirmation_id } });
  expect(placed.status()).toBe(201);
  return ((await placed.json()) as { order_id: string }).order_id;
}

test("orders: empty state offers browsing and Genie", async ({ page }) => {
  await signUp(page);
  await page.goto("/orders");
  const empty = page.getByTestId("empty-state");
  await expect(empty).toContainText("No orders yet");
  await expect(empty.getByRole("link", { name: "Browse restaurants" })).toBeVisible();
  await expect(empty.getByRole("link", { name: "Ask Genie" })).toHaveAttribute("href", "/genie");
  // No live bar without an order.
  await expect(page.getByTestId("live-order-bar")).toHaveCount(0);
});

test("a live order: bar on other pages, large ticket in orders, minutes first on tracking", async ({
  page,
}) => {
  await signUp(page);
  const orderId = await placeOrder(page);

  // Home: the slim live bar links to tracking.
  await page.goto("/");
  const bar = page.getByTestId("live-order-bar");
  await expect(bar).toContainText("Chaat Hub 1");
  await expect(bar).toContainText(/\d+ min/);
  await expect(bar.getByRole("link")).toHaveAttribute("href", `/orders/${orderId}`);

  // Orders: the live order is a large ticket with Track; the bar isn't repeated here.
  await page.goto("/orders");
  await expect(page.getByTestId("live-order-bar")).toHaveCount(0);
  const live = page.getByTestId("live-order-row");
  await expect(live).toHaveCount(1);
  await expect(live.getByRole("progressbar")).toBeVisible();
  await live.getByRole("link", { name: "Track order" }).click();

  // Tracking: minutes and status first, the cooking scene, no "updates on its own" filler.
  await expect(page).toHaveURL(new RegExp(`/orders/${orderId}$`));
  await expect(page.getByTestId("minutes-left")).toHaveText(/^\d+$/);
  await expect(page.getByTestId("route-map")).toHaveAttribute("data-scene", "cooking");
  await expect(page.getByText("This page updates on its own")).toHaveCount(0);
  await expect(page.getByText("It isn't a live map.")).toBeVisible();
  // Receipt: the total, the breakdown one tap away.
  const receipt = page.getByTestId("receipt");
  await expect(receipt).toContainText("₹380.15");
  await expect(receipt.getByText("Delivery", { exact: true })).toBeHidden();
  await receipt.getByText("Total").first().click();
  await expect(receipt.getByText("Delivery", { exact: true })).toBeVisible();

  // Cancel while allowed: the stamp says Cancelled, the order drops out of the live views.
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Cancelled");
  await expect(page.getByTestId("route-map")).toHaveAttribute("data-scene", "cancelled");
  await expect(page.getByTestId("minutes-left")).toHaveCount(0);

  await page.goto("/orders");
  await expect(page.getByTestId("live-order-row")).toHaveCount(0);
  await expect(page.getByTestId("past-order-row")).toContainText("Cancelled");
  await page.goto("/");
  await expect(page.getByTestId("live-order-bar")).toHaveCount(0);
});

test("tracking: once the kitchen starts, cancel is gone and says why", async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page);
  const orderId = await placeOrder(page);
  await page.goto(`/orders/${orderId}`);
  // SIM_SPEED=5 in the browser server: preparing within about 12 s. A deployment runs in real time (60 s).
  await expect(page.getByTestId("order-status")).toHaveText(/Preparing|Out for delivery/, {
    timeout: process.env.BASE_URL ? 90_000 : 40_000,
  });
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await expect(page.getByTestId("cancel-closed")).toBeVisible();
});
