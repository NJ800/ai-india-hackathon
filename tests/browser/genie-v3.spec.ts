import { expect, test, type Page } from "@playwright/test";

/**
 * Redesign v3, phase 2: Genie's welcome cards, photo strip, tappable choices,
 * states (no results, offline, error) and the editable cart ticket. Scripted
 * model, local test server only.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`g3${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("5000");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
  await page.goto("/genie");
  await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
}

async function say(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

test("welcome: real dish cards; Add puts a dish in the cart with no Genie message", async ({
  page,
}) => {
  await signUp(page);
  const ideas = page.getByTestId("suggestions");
  await expect(ideas).toBeVisible();
  await expect(ideas.locator('[data-testid="dish-card"][data-size="lg"]')).toHaveCount(1);
  // Every card shows a photo or the designed fallback, never a blank box.
  const cards = ideas.getByTestId("dish-card");
  const n = await cards.count();
  for (let i = 0; i < n; i++) {
    await expect(cards.nth(i).locator('img, [data-testid="photo-fallback"]').first()).toBeVisible();
  }
  await expect(page.getByTestId("tiffin-mark").first()).toHaveAttribute("data-state", "idle");

  await cards.first().getByRole("button", { name: /^Add / }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await expect(page.getByTestId("msg-user")).toHaveCount(0);
  await expect(page.getByTestId("msg-assistant")).toHaveCount(0);

  // The cart ticket edits in place: one more, then swap options, still no Genie message.
  const panel = page.getByTestId("cart-panel");
  await panel.getByRole("button", { name: /^One more / }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("2");
  await panel.getByRole("button", { name: /^Swap / }).click();
  await expect(panel.getByTestId("swap-options")).toBeVisible();
  await expect(page.getByTestId("msg-user")).toHaveCount(0);
});

test("a search shows a photo strip; a numbered list becomes tappable choices", async ({ page }) => {
  await signUp(page);
  await say(page, "something spicy");
  const reply = page.getByTestId("msg-assistant").last();
  await expect(reply.getByTestId("dish-strip")).toBeVisible();
  await expect(reply.getByTestId("dish-strip").getByTestId("dish-card").first()).toBeVisible();
  const choices = page.getByTestId("reply-options");
  await expect(choices).toBeVisible();
  // Follow-up chips fill the box; choices send.
  await expect(page.getByTestId("input-chips")).toContainText("Show cheaper ones");
  const before = await page.getByTestId("msg-assistant").count();
  await choices.getByRole("button").first().click();
  await expect(page.getByTestId("msg-user").last()).toHaveText("Option 1");
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
});

test("no results is said plainly", async ({ page }) => {
  await signUp(page);
  await say(page, "search zzqxw");
  await expect(page.getByTestId("no-results")).toContainText("Nothing matched every rule");
});

test("offline: a note, the typed words stay, Send waits for the connection", async ({
  page,
  context,
}) => {
  await signUp(page);
  await page.getByLabel("Message Genie").fill("paneer under 250");
  await context.setOffline(true);
  await expect(page.getByTestId("offline-note")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  await expect(page.getByLabel("Message Genie")).toHaveValue("paneer under 250");
  await context.setOffline(false);
  await expect(page.getByTestId("offline-note")).toBeHidden();
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
});

test("voice settings sit behind one icon; the safety line stays visible", async ({ page }) => {
  // A minimal speech API, so the voice controls render in headless Chromium.
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      start() {}
      stop() {}
      abort() {}
      addEventListener() {}
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition });
  });
  await signUp(page);
  await expect(page.getByText("Nothing is ordered until you confirm.")).toBeVisible();
  const settings = page.getByRole("button", { name: "Voice settings" });
  await expect(page.getByText("Read replies aloud")).toHaveCount(0);
  await settings.click();
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#voice-settings")).toBeVisible();
});
