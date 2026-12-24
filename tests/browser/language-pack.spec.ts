import { expect, test, type Page } from "@playwright/test";

/**
 * The language-pack §0 conversation, end to end in the browser: no internal
 * "₹171 limit", a bare "yes" to an either/or question is not taken as a
 * choice, and "chowmein" (no dish is named that) over the user's own ₹200 is
 * asked about with its real total instead of being previewed silently.
 * Scripted model (playwright.config.ts) driven by the code notes; tools,
 * limits, alias search, DB and UI are real.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`lp${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("500");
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

test("dairy free under 200 → yes → chowmein: no ₹171, 'which one?', asks ₹X vs ₹200 before any preview", async ({
  page,
}) => {
  await signUp(page);

  await say(page, "kuch dairy free khana dikhao 200 ke andar");
  const list = replies(page).last();
  await expect(list).toContainText("Aapke ₹200 ke andar:");
  await expect(list).toContainText("Pehla wala ya doosra?");
  await expect(list).not.toContainText("171");

  await say(page, "yes");
  await expect(replies(page).last()).toContainText("Kaunsa wala?");

  await say(page, "ek kaaam karo chowmein khia do");
  const ask = replies(page).last();
  await expect(ask).toContainText(
    / se Veg Hakka Noodles \(dairy-free ✓\) ₹[\d.]+ ka padega, aapne ₹200 bola tha\. Chalega, ya ₹200 ke andar kuch aur dikhaun\?/,
  );
  // Asked first: nothing previewed, so no payment choice or summary yet.
  await expect(page.getByTestId("payment-choice")).toHaveCount(0);
  await expect(page.getByTestId("order-card")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("171");
  await page.screenshot({
    path: "docs/screenshots/genie-language-pack-desktop.png",
    fullPage: false,
  });
});
