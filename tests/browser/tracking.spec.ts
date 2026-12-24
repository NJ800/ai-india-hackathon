import { expect, test, type Page } from "@playwright/test";

/**
 * Live order tracking (G3): the order page follows the order over Server-Sent
 * Events, and falls back to polling when EventSource is missing.
 * The browser test server runs the simulator at SIM_SPEED=5, so an order is
 * accepted about 4 s after it is placed; a deployment (SIM_SPEED=1) takes 20 s,
 * plus up to one 3 s poll, hence the 30 s waits.
 */

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`track${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("600");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(
    page.getByRole("heading", { name: "What are you craving in Bengaluru?" }),
  ).toBeVisible();
}

/** Places one Mysore Masala Dosa (₹380.15 with delivery and GST) through the REST API. */
async function placeOrder(page: Page): Promise<string> {
  const add = await page.request.post("/api/cart", { data: { dish_id: "D0001" } });
  expect(add.ok()).toBe(true);
  const preview = await page.request.post("/api/orders/preview", { data: {} });
  expect(preview.status()).toBe(201);
  const { confirmation_id } = (await preview.json()) as { confirmation_id: string };
  const placed = await page.request.post("/api/orders", { data: { confirmation_id } });
  expect(placed.status()).toBe(201);
  return ((await placed.json()) as { order_id: string }).order_id;
}

test("the order page updates over the live stream, with polling blocked", async ({ page }) => {
  await signUp(page);
  const orderId = await placeOrder(page);

  // The first load goes through (twice under React's dev StrictMode); once the order
  // is on screen, every polling request is refused, so only the stream can update it.
  let blockPolling = false;
  await page.route(`**/api/orders/${orderId}`, (route) =>
    blockPolling ? route.abort() : route.continue(),
  );
  const stream = page.waitForRequest(`**/api/orders/${orderId}/events`);

  await page.goto(`/orders/${orderId}`);
  const status = page.getByTestId("order-status");
  // A cold `next dev` compile can take longer than the 4 s to "Accepted", so start
  // from whatever stage is on screen and wait for the stream to move it on.
  await expect(status).toHaveText(/^(Placed|Accepted)$/);
  const first = (await status.textContent()) ?? "";
  blockPolling = true;
  await stream;
  await expect(status).not.toHaveText(first, { timeout: 30_000 });
});

test("without EventSource the order page polls instead", async ({ page }) => {
  await page.addInitScript(() => {
    // @ts-expect-error: simulate a browser without Server-Sent Events
    delete window.EventSource;
  });
  await signUp(page);
  const orderId = await placeOrder(page);

  let streams = 0;
  page.on("request", (r) => {
    if (r.url().endsWith(`/api/orders/${orderId}/events`)) streams++;
  });
  await page.goto(`/orders/${orderId}`);
  await expect(page.getByTestId("order-status")).toHaveText("Accepted", { timeout: 30_000 });
  expect(streams).toBe(0);
});
