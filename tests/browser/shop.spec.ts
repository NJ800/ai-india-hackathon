import { expect, test, type Page } from "@playwright/test";

/**
 * Browse + checkout without Genie: restaurants → menu (guardrails visible) →
 * cart conflict → checkout with both acknowledgements → tracking → cancel.
 * No LLM involved, so it also runs against a deployment (BASE_URL). The local
 * test server has no Razorpay keys; the production deployment has test keys.
 */

/** A deployment run (BASE_URL) has Razorpay test keys, so it offers online payment. */
const HAS_PAYMENTS = Boolean(process.env.BASE_URL);

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`shop${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("Peanut").check();
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("400");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(
    page.getByRole("heading", { name: "What are you craving in Bengaluru?" }),
  ).toBeVisible();
}

const dish = (page: Page, id: string) =>
  page.locator(`[data-testid="dish-row"][data-dish="${id}"]`);

test("browse, guardrails, checkout with acknowledgements, track and cancel", async ({ page }) => {
  await signUp(page);
  await expect(page.getByTestId("profile")).toContainText("peanut");

  // Closed restaurants are listed (last) with a Closed badge.
  const closed = page.getByTestId("restaurant-row").filter({ hasText: "Spice Junction 13" });
  await expect(closed.getByTestId("open-badge")).toHaveText("Closed");

  // Menu: the peanut dish is shown as blocked, with the reason and no Add button.
  // R001 can also sit in a carousel; click the one in the full grid.
  await page.getByTestId("restaurant-list").locator(`a[href="/restaurants/R001"]`).click();
  await expect(page).toHaveURL(/\/restaurants\/R001$/);
  await expect(dish(page, "D0010")).toContainText("Contains peanut");
  await expect(dish(page, "D0010").getByRole("button")).toHaveCount(0);
  await expect(page.getByText("From the restaurant")).toBeVisible();

  // Add an allowed dish: the nav count updates.
  await dish(page, "D0001").getByRole("button", { name: "Add Mysore Masala Dosa" }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");

  // A dish from another restaurant asks before replacing the cart; keep it.
  await page.goto("/restaurants/R019");
  await page.getByTestId("menu-allowed").getByRole("button", { name: /^Add / }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Your cart has items from Chaat Hub 1");
  await page.getByRole("button", { name: "Keep current cart" }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");

  // Checkout: 6 × ₹343 = ₹2,058 + ₹20 delivery + ₹102.90 GST = ₹2,180.90 → over the ₹400 budget and over ₹2,000.
  await page.getByRole("link", { name: /^Cart/ }).click();
  await expect(page).toHaveURL(/\/cart$/);
  const more = page.getByRole("button", { name: "One more Mysore Masala Dosa" });
  for (let q = 2; q <= 6; q++) {
    await more.click();
    await expect(page.getByTestId("cart-items")).toContainText(String(q));
    await expect(more).toBeEnabled();
  }
  await expect(page.getByTestId("cart-count")).toHaveText("6");
  await page.getByRole("button", { name: "Review order" }).click();

  const place = page.getByRole("button", { name: /^Place order/ });
  await expect(page.getByTestId("preview")).toContainText("₹2,180.90");
  await expect(page.getByTestId("acks").getByRole("checkbox")).toHaveCount(2);
  if (HAS_PAYMENTS) {
    // Razorpay test keys: online payment is offered; pay on delivery stays the default.
    const pay = page.getByTestId("pay-method");
    await expect(pay.getByRole("radio", { name: "Pay online" })).toBeVisible();
    await expect(pay.getByRole("radio", { name: "Pay on delivery" })).toBeChecked();
  } else {
    // No Razorpay keys on this server: online payment is not offered at all.
    await expect(page.getByTestId("pay-method")).toHaveCount(0);
  }
  await expect(place).toBeDisabled();
  await expect(page.getByText("Tick both boxes above to place this order.")).toBeVisible();
  await page.getByLabel(/over my ₹400 budget/).check();
  await expect(place).toBeDisabled();
  await page.getByLabel("I understand this order is over ₹2,000.").check();
  await expect(place).toBeEnabled();
  await place.click();

  // Order page: tracking, then cancel through the confirmation dialog.
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("cart-count")).toHaveText("0");
  await expect(page.getByText("You confirmed this order was over ₹2,000.")).toBeVisible();
  await expect(page.getByTestId("payment-status")).toHaveText("Cash on delivery");
  // The route drawing says what it is, and a live order has its scooter.
  const route = page.getByTestId("route-map");
  await expect(route).toContainText(
    "The route is a drawing, timed from the order. It isn't a live map.",
  );
  await expect(route.getByTestId("route-scooter")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Cancelled");
  await expect(page.getByTestId("payment-status")).toHaveText("Cash on delivery · not charged");
  // Cancelled: no scooter and no arrival time anywhere on the page.
  await expect(route.getByTestId("route-scooter")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Cancelled/ })).toBeVisible();
  await expect(page.getByText(/Arriving/)).toHaveCount(0);

  // History lists it.
  await page.getByRole("link", { name: "Orders", exact: true }).first().click();
  await expect(page.getByTestId("order-list")).toContainText("Chaat Hub 1");
  await expect(page.getByTestId("order-list")).toContainText("Cancelled");

  // Reorder: items go back into the cart after a fresh check; nothing is placed until checkout.
  await page.getByTestId("order-list").getByTestId("reorder").first().click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId("reorder-notice")).toContainText("6× Mysore Masala Dosa");
  await expect(page.getByTestId("cart-count")).toHaveText("6");
  await expect(page.getByRole("button", { name: "Review order" })).toBeVisible();

  // Reordering again with a full cart asks before replacing it.
  await page.getByRole("link", { name: "Orders", exact: true }).first().click();
  await page.getByTestId("order-list").getByTestId("reorder").first().click();
  await expect(page.getByRole("dialog")).toContainText("Replace your cart?");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page).toHaveURL(/\/orders$/);
});

test("menu tiles explain why a dish suits the profile", async ({ page }) => {
  await signUp(page);
  await page.goto("/restaurants/R001");
  await expect(dish(page, "D0001").getByTestId("dish-why")).toContainText(
    "Why this dish: Veg · no peanut",
  );
  // Blocked dishes get a reason they can't be ordered, never a "why".
  await expect(dish(page, "D0010").getByTestId("dish-why")).toHaveCount(0);
});

test("signed-in pages redirect to sign-in when signed out", async ({ page }) => {
  for (const path of ["/cart", "/orders", "/restaurants/R001", "/genie"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test("cuisine rail filters the grid and carousels hide while filtering", async ({ page }) => {
  await signUp(page);
  const rails = page.getByRole("heading", { name: "Top rated" });
  const list = page.getByTestId("restaurant-list");
  await expect(list.getByTestId("restaurant-row").first()).toBeVisible();
  // Carousels need open restaurants, so they depend on the time of day; check them only when shown.
  const hadRails = await rails.isVisible();

  const chip = page
    .getByRole("navigation", { name: "Cuisines" })
    .getByRole("button", { name: "Desserts" });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  if (hadRails) await expect(rails).toBeHidden();
  await expect(list).toHaveAttribute("aria-busy", "false");
  const rows = list.getByTestId("restaurant-row");
  await expect(rows.first()).toBeVisible();
  for (const text of await rows.allInnerTexts()) expect(text).toContain("Desserts");

  // Toggling the chip off restores the store front.
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("heading", { name: "All restaurants" })).toBeVisible();
});

test("the rating filter keeps only restaurants rated at least that", async ({ page }) => {
  await signUp(page);
  const list = page.getByTestId("restaurant-list");
  const rows = list.getByTestId("restaurant-row");
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();

  await page.getByLabel("Minimum rating").selectOption("4.5");
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  await expect(list).toHaveAttribute("aria-busy", "false");
  await expect(rows.first()).toBeVisible();
  const ratings = (await rows.allTextContents()).map((t) => Number(/Rating(\d\.\d)/.exec(t)?.[1]));
  expect(ratings.length).toBeLessThan(before);
  for (const rating of ratings) expect(rating).toBeGreaterThanOrEqual(4.5);
});

test("'Right now' suggestions: headline for the city, chips search for a dish the user can order", async ({
  page,
}) => {
  await signUp(page);
  const box = page.getByTestId("suggestions");
  await expect(box).toBeVisible();
  // Local test server has weather off, so the headline is time-of-day only; a deployment may add weather.
  await expect(page.getByTestId("suggestions-headline")).toContainText("in Bengaluru");
  const chips = box.getByTestId("suggestion");
  expect(await chips.count()).toBeGreaterThan(0);
  expect(await chips.count()).toBeLessThanOrEqual(3);

  await chips.first().click();
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  await expect(page.getByPlaceholder("Dosa, biryani, a restaurant…")).not.toHaveValue("");
  await expect(page.getByRole("button", { name: "Open now" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByTestId("restaurant-list").getByTestId("restaurant-row").first(),
  ).toBeVisible();
});

test("mobile home: the first restaurant's photo is in the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page);
  const first = page.getByTestId("restaurant-row").first();
  await expect(first).toBeVisible();
  const box = await first.locator(".card-photo").boundingBox();
  expect(box).not.toBeNull();
  // The whole 4:3 photo (with its rating and dish chips) fits above the fold.
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
});
