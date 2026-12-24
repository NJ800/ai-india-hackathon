import { expect, test, type Page } from "@playwright/test";

/**
 * Regression tests for the three trust bugs found in the 24 Dec design review
 * (redesign v3, phase 1). Scripted model, local test server only.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`rg${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("5000");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
}

async function say(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

async function placeThroughGenie(page: Page) {
  await say(page, "add D0001");
  await say(page, "preview");
  await say(page, "yes");
  await expect(page.getByTestId("confirm-card").last()).toHaveAttribute("data-state", "placed");
}

async function orderIds(page: Page): Promise<string[]> {
  const r = await page.request.get("/api/orders/history?limit=10");
  const body = (await r.json()) as { orders: { order_id: string }[] };
  return body.orders.map((o) => o.order_id);
}

test("Genie panel tracks the active order; orders count is true; scooter waits", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/genie");
  await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });

  // Two orders: A stays active, B is cancelled through Genie, so B is the order Genie touched last.
  await placeThroughGenie(page);
  const [a] = await orderIds(page);
  await placeThroughGenie(page);
  const [b] = await orderIds(page);
  expect(a && b && a !== b).toBeTruthy();
  await say(page, `cancel ${b}`);
  await expect(
    page.locator('[data-testid="tool-call"][data-tool="cancel_order"]').last(),
  ).toHaveAttribute("data-status", "ok");

  // Bug 1: the panel shows active order A, not cancelled order B.
  const card = page.getByTestId("order-card");
  await expect(card).toContainText(`#${a!.slice(0, 8)}`);
  await expect(card.getByTestId("order-status")).not.toHaveText("Cancelled");

  // Bug 3: the subtitle is true for two orders, not "Your 50 most recent orders".
  await page.goto("/orders");
  await expect(page.getByTestId("order-list").locator("[data-testid$=order-row]")).toHaveCount(2);
  await expect(page.getByText("2 orders. Times are IST.")).toBeVisible();
  await expect(page.getByText(/50 most recent/)).toHaveCount(0);

  // Bug 2: before "Out for delivery" the scooter is at the restaurant, the route's start.
  await page.goto(`/orders/${a}`);
  const route = page.getByTestId("route-map");
  await expect(route).toBeVisible();
  const status = await page.getByTestId("order-status").first().textContent();
  test.skip(
    status === "Out for delivery" || status === "Delivered",
    "the order already left; the unit tests cover this case",
  );
  await expect(route.getByRole("img")).toHaveAttribute(
    "aria-label",
    "Route drawing. The order is still at the restaurant.",
  );
  await page.waitForTimeout(500); // past the 60 ms first paint
  await expect(route.getByTestId("route-scooter")).toHaveAttribute(
    "style",
    /translate\(28px, 86px\)/,
  );
});
