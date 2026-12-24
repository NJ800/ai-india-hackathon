import { expect, test, type Page } from "@playwright/test";

/**
 * Genie order flow in a real browser: sign up → chat → trace → live cart →
 * preview → confirmation gate (second yes over budget) → tracking card.
 *
 * Runs against the local test server, which uses the scripted model
 * (LLM_PROVIDER=script, see playwright.config.ts): the tools, gate, DB and UI
 * are real; only the LLM's decisions are scripted. Skipped for BASE_URL runs
 * (a deployment has a real LLM, which doesn't follow the script).
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page, budget: number) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`pw${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill(String(budget));
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
  await page.getByRole("link", { name: "Genie", exact: true }).first().click();
  // The test server is `next dev`: the first visit compiles /genie on demand, which can
  // take longer than the default 5 s while other workers load it too.
  await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
}

async function say(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible(); // stream finished
}

const lastCall = (page: Page, tool: string) =>
  page.locator(`[data-testid="tool-call"][data-tool="${tool}"]`).last();

test("order flow with trace, live cart, gate and tracking", async ({ page }) => {
  await signUp(page, 300);

  // Guardrail: a non-veg dish is refused by the server. The chat says so in plain words
  // (no error code), and the collapsed trace keeps the raw code.
  await say(page, "add D0002");
  await expect(page.getByTestId("step-note").last()).toContainText(/^Skipped .+ — not allowed/);
  await expect(page.getByTestId("step-note").last()).not.toContainText("DIET_CONFLICT");
  const steps = page
    .getByTestId("msg-assistant")
    .last()
    .getByRole("button", { name: /How I did this · 1 step/ });
  await expect(steps).toHaveAttribute("aria-expanded", "false");
  await expect(lastCall(page, "add_to_cart")).toBeHidden();
  await steps.click();
  await expect(lastCall(page, "add_to_cart")).toBeVisible();
  await expect(lastCall(page, "add_to_cart")).toHaveAttribute("data-status", "error");
  await expect(lastCall(page, "add_to_cart")).toContainText("Blocked: not allowed");
  await lastCall(page, "add_to_cart").getByRole("button", { name: "Show details" }).click();
  await expect(lastCall(page, "add_to_cart")).toContainText("DIET_CONFLICT");

  // Add to cart: the trace shows it and the cart panel refreshes.
  await say(page, "add 2 D0001");
  await expect(lastCall(page, "add_to_cart")).toHaveAttribute("data-status", "ok");
  const cart = page.getByTestId("cart-panel");
  await expect(cart).toContainText("2× Mysore Masala Dosa");
  await expect(cart).toContainText("over");

  // The trace expands to human steps, and "Show details" reveals args and result.
  await page
    .getByTestId("msg-assistant")
    .last()
    .getByRole("button", { name: /How I did this/ })
    .click();
  await expect(lastCall(page, "add_to_cart")).toContainText("Added Mysore Masala Dosa");
  await expect(lastCall(page, "add_to_cart")).toContainText("2 items");
  await lastCall(page, "add_to_cart").getByRole("button", { name: "Show details" }).click();
  await expect(lastCall(page, "add_to_cart")).toContainText('"dish_id": "D0001"');

  // Preview: over the ₹300 budget, so it needs an acknowledgement.
  await say(page, "preview");
  await expect(lastCall(page, "preview_order")).toContainText("needs your OK: over your budget");
  await expect(page.getByTestId("ack-notice").last()).toContainText("over your budget");
  // The confirm card: items with diet mark and allergen facts, and a first-of-two button.
  const summary = page.getByTestId("confirm-card").last();
  await expect(summary).toHaveAttribute("data-state", "needs-ack");
  await expect(summary).toContainText("Mysore Masala");
  await expect(summary).toContainText(/Spice \d of 5|Not spicy/);
  await expect(summary.getByRole("button", { name: /Confirm, 1 of 2/ })).toBeEnabled();

  // First yes: the code gate refuses and asks for a second confirmation.
  await say(page, "yes");
  // Waiting for the second yes is an expected step (amber), not a failure (design brief §5).
  await expect(lastCall(page, "place_order")).toHaveAttribute("data-status", "needs-yes");
  await expect(lastCall(page, "place_order")).toContainText("Waiting for your second yes");
  await expect(page.getByTestId("order-card")).toHaveCount(0);
  // The second OK must be typed: the card says so and offers no button for it.
  await expect(summary).toHaveAttribute("data-state", "after-first-yes");
  await expect(summary.getByTestId("second-yes-note")).toContainText("type yes");
  await expect(summary.getByRole("button")).toHaveCount(0);
  // Nothing is placed yet, so nothing celebrates.
  await expect(page.getByTestId("celebrate")).toHaveCount(0);

  // Second yes: placed. The cart empties and the tracking card appears and advances.
  await say(page, "haan");
  await expect(lastCall(page, "place_order")).toHaveAttribute("data-status", "ok");
  await expect(summary).toHaveAttribute("data-state", "placed");
  // Placed: the tick, then one burst of at most 26 bits that is gone within ~1.1 s.
  await expect(summary.getByTestId("placed-note")).toContainText("You confirmed this order.");
  const burst = page.getByTestId("celebrate");
  await expect(burst).toHaveCount(1);
  expect(await burst.evaluate((el) => el.childElementCount)).toBeLessThanOrEqual(26);
  await expect.poll(() => burst.evaluate((el) => el.childElementCount), { timeout: 2_000 }).toBe(0);
  await expect(cart).toContainText("Empty");
  const card = page.getByTestId("order-card");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Mysore Masala");
  // SIM_SPEED=5 on the test server: accepted after ~4 s.
  await expect(page.getByTestId("order-status")).not.toHaveText("Placed", { timeout: 15_000 });
});

test("place without a shown preview is refused by the gate", async ({ page }) => {
  await signUp(page, 5000);
  await say(page, "add D0001");
  await say(page, `place ${"a".repeat(32)}`);
  await expect(lastCall(page, "place_order")).toContainText("Held until you see a preview");
  await expect(page.getByTestId("order-card")).toHaveCount(0);
});

test("a status line while Genie works, a collapsed trace after, and a note for an empty reply", async ({
  page,
}) => {
  await signUp(page, 500);

  // Working: one friendly status line (no tool names), announced politely.
  await page.getByLabel("Message Genie").fill("search dosa; slow");
  await page.getByRole("button", { name: "Send" }).click();
  const status = page.getByTestId("genie-status");
  await expect(status).toBeVisible();
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toContainText(/…$/);
  await expect(status).not.toContainText("search_restaurants");
  // The trace link only appears once the reply is done.
  await expect(page.getByRole("button", { name: /How I did this/ })).toHaveCount(0);

  // Replied: the status line is gone and the trace is a quiet, collapsed link.
  // (20 s like the other reply waits: under parallel `next dev` a turn can be slow.)
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  await expect(status).toHaveCount(0);
  const reply = page.getByTestId("msg-assistant").last();
  const trace = reply.getByRole("button", { name: /How I did this · 1 step/ });
  await expect(trace).toHaveAttribute("aria-expanded", "false");
  await trace.click();
  await expect(lastCall(page, "search_restaurants")).toContainText(
    "Searched restaurants (veg, dosa)",
  );
  await expect(lastCall(page, "search_restaurants")).toContainText(
    /Found \d+ restaurants?|No matches/,
  );

  // A model that returns no text after a tool still leaves a readable, honest message.
  await say(page, "search dosa; silent");
  await expect(page.getByTestId("msg-assistant").last()).toContainText(
    "Sorry, I couldn't finish that. Nothing was ordered",
  );
  await expect(
    page
      .getByTestId("msg-assistant")
      .last()
      .getByRole("button", { name: /How I did this/ }),
  ).toBeVisible();
});

test("suggestion chips fill the box; the user sends", async ({ page }) => {
  await signUp(page, 500);
  const chip = page.getByTestId("suggestions").getByTestId("suggestion").first();
  await expect(chip).toBeVisible();
  await chip.click();
  // A chip never sends by itself (design brief §5): nothing is in the chat yet.
  await expect(page.getByTestId("msg-user")).toHaveCount(0);
  await expect(page.getByLabel("Message Genie")).toHaveValue(/^Suggest .+ I can order right now$/);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-user").first()).toContainText(
    /^Suggest .+ I can order right now$/,
  );
  await expect(page.getByTestId("msg-assistant")).toHaveCount(1);
});

test("the twig shows elapsed time on a slow turn, and Stop leaves the cart alone", async ({
  page,
}) => {
  await signUp(page, 500);
  await expect(page.getByTestId("rules-line")).toContainText("Always applied: Vegetarian");
  await page.getByLabel("Message Genie").fill("hang");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("genie-status")).toBeVisible();
  await expect(page.getByTestId("genie-elapsed")).toContainText(/^\d+ s/, { timeout: 10_000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("stopped-note")).toHaveText("Stopped. Your cart stays as it is.");
  await expect(page.getByTestId("genie-status")).toHaveCount(0);
});
