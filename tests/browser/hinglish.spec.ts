import { expect, test, type Page } from "@playwright/test";

/**
 * Regression for the live Hinglish bug: "kuch teekha khana hai" → "5" →
 * "cod karna" was refused, the model looped preview → place → preview, the
 * "pay online" notice repeated per tool call and the reply hung on
 * "Writing up your order summary…". Scripted model (playwright.config.ts);
 * tools, gate, DB and UI are real.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page, budget = 500) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`hing${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill(String(budget));
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
  await page.goto("/genie");
  await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
}

const replies = (page: Page) => page.getByTestId("msg-assistant");

async function say(page: Page, text: string) {
  const before = await replies(page).count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(replies(page)).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
}

test("kuch teekha khana hai → 5 → cod karna places one COD order, in Hinglish, with one payment choice", async ({
  page,
}) => {
  await signUp(page);
  await say(page, "kuch teekha khana hai");
  await expect(replies(page).last()).toContainText("Teekhe options:");
  await expect(replies(page).last()).toContainText("5. ");

  await say(page, "5");
  const summary = replies(page).last();
  await expect(summary).toContainText("COD se order place karoon?");
  await expect(summary).not.toContainText("Shall I");
  // One payment choice, under the newest summary only, never per step.
  await expect(page.getByTestId("payment-choice")).toHaveCount(1);
  await expect(page.getByTestId("genie-status")).toHaveCount(0);

  await say(page, "cod karna");
  await expect(page.getByTestId("order-card")).toBeVisible();
  await expect(page.getByTestId("payment-choice")).toHaveCount(0);
  await expect(page.getByTestId("chat-error")).toHaveCount(0);
});

test("a looping model is stopped: still one payment choice, and the turn ends with a reply", async ({
  page,
}) => {
  await signUp(page);
  await say(page, "add D0001");
  await say(page, "preview");
  await expect(page.getByTestId("payment-choice")).toHaveCount(1);
  await say(page, "loop");
  // At most one more summary, still exactly one choice (under the newest), and text.
  await expect(page.getByTestId("payment-choice")).toHaveCount(1);
  await expect(replies(page).last().locator("p").first()).not.toBeEmpty();
  await expect(page.getByTestId("order-card")).toHaveCount(0);
});

test("Cash on delivery button confirms the summary through the gate", async ({ page }) => {
  await signUp(page);
  await say(page, "add D0001");
  await say(page, "preview");
  const before = await replies(page).count();
  await page
    .getByTestId("payment-choice")
    .getByRole("button", { name: "Cash on delivery" })
    .click();
  await expect(replies(page)).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByTestId("order-card")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("msg-user").last()).toHaveText("Yes, cash on delivery");
});

test("a stream that never ends times out into an error with Retry", async ({ page }) => {
  await page.clock.install();
  await signUp(page);
  await page.getByLabel("Message Genie").fill("hang");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await page.clock.fastForward(46_000);
  const err = page.getByTestId("chat-error");
  await expect(err).toBeVisible();
  await expect(err).toContainText("Genie stopped responding");
  await expect(err).toContainText("Nothing was ordered.");
  await expect(err.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("genie-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("after an over-budget warning the one-tap COD button is gone: the OK must be typed", async ({
  page,
}) => {
  await signUp(page, 100);
  await say(page, "add D0001");
  await say(page, "preview");
  await page
    .getByTestId("payment-choice")
    .getByRole("button", { name: "Cash on delivery" })
    .click();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  // The gate waits for a typed second yes: shown as amber "needs-yes", never placed.
  await expect(page.locator('[data-tool="place_order"]').last()).toHaveAttribute(
    "data-status",
    "needs-yes",
  );
  await expect(page.getByTestId("payment-choice")).toHaveCount(0);
  await expect(page.getByTestId("order-card")).toHaveCount(0);
});
