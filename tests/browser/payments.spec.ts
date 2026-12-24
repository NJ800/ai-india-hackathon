import { expect, test, type Page } from "@playwright/test";

/**
 * Online payment, client side (B8). The test server has no Razorpay keys, so our
 * three payment routes are mocked with page.route and Checkout with an init
 * script. This checks the browser flow: the choice appears only when enabled,
 * Checkout gets the server's order id, amount and public key, the success payload
 * goes to /verify untouched, and refund / dismiss outcomes are explained.
 * The server rules (signatures, amounts, refunds) are covered by payments.test.ts.
 */

const START = {
  payment_id: "00000000-0000-4000-8000-000000000001",
  key_id: "rzp_test_Browser1",
  razorpay_order_id: "order_Browser1",
  amount_paise: 38015,
  currency: "INR",
  total_rupees: 380.15,
  restaurant_name: "Chaat Hub 1",
  expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
};

async function setup(page: Page, outcome: "pay" | "dismiss") {
  await page.addInitScript((mode) => {
    const w = window as unknown as Record<string, unknown>;
    w.Razorpay = class {
      constructor(private o: Record<string, unknown>) {
        w.__rzpOptions = {
          key: o.key,
          amount: o.amount,
          order_id: o.order_id,
          currency: o.currency,
        };
      }
      on() {}
      open() {
        setTimeout(() => {
          if (mode === "pay") {
            (this.o.handler as (r: unknown) => void)({
              razorpay_order_id: this.o.order_id,
              razorpay_payment_id: "pay_Browser1",
              razorpay_signature: "ab".repeat(32),
            });
          } else {
            (this.o.modal as { ondismiss: () => void }).ondismiss();
          }
        }, 50);
      }
    };
  }, outcome);
  await page.route("**/api/payments/config", (r) =>
    r.fulfill({ json: { enabled: true, test_mode: true, key_id: START.key_id } }),
  );
  await page.route("**/api/payments/start", (r) => r.fulfill({ json: START }));

  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`pay${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /What are you craving/ })).toBeVisible();
  await page.goto("/restaurants/R001");
  await page
    .locator('[data-testid="dish-row"][data-dish="D0001"]')
    .getByRole("button", { name: "Add Mysore Masala Dosa" })
    .click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto("/cart");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("pay-method")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Place order/ })).toBeVisible(); // COD by default
  await page.getByText("Pay online").click();
}

test("pay online: Checkout gets the server's order; a refund outcome is explained", async ({
  page,
}) => {
  let verifyBody: unknown;
  await page.route("**/api/payments/verify", async (r) => {
    verifyBody = r.request().postDataJSON();
    await r.fulfill({
      status: 409,
      json: {
        code: "PAYMENT_REFUNDED",
        message:
          "The order couldn't be placed, so your payment is being refunded in full. The cart changed after the preview. Preview again.",
        details: { reason: "CART_CHANGED" },
      },
    });
  });
  await setup(page, "pay");
  await expect(page.getByText(/Test card 4100 2800 0000 1007/)).toBeVisible();
  await page.getByRole("button", { name: /^Pay ₹380\.15 & place order/ }).click();

  await expect(page.getByText(/refunded in full\. The cart changed/)).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { __rzpOptions: unknown }).__rzpOptions),
  ).toEqual({
    key: START.key_id,
    amount: START.amount_paise,
    order_id: START.razorpay_order_id,
    currency: "INR",
  });
  expect(verifyBody).toEqual({
    razorpay_order_id: START.razorpay_order_id,
    razorpay_payment_id: "pay_Browser1",
    razorpay_signature: "ab".repeat(32),
  });
  // The stale preview is dropped: the user reviews again before anything else.
  await expect(page.getByRole("button", { name: "Review again" })).toBeVisible();
});

test("closing Checkout charges and orders nothing", async ({ page }) => {
  let verified = false;
  await page.route("**/api/payments/verify", (r) => {
    verified = true;
    return r.abort();
  });
  await setup(page, "dismiss");
  await page.getByRole("button", { name: /^Pay ₹380\.15 & place order/ }).click();
  await expect(page.getByText("Payment cancelled. Nothing was charged or ordered.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay ₹380\.15 & place order/ })).toBeEnabled();
  expect(verified).toBe(false);
  await expect(page.getByTestId("cart-count")).toHaveText("1");
});
