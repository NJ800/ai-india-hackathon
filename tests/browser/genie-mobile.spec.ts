import { expect, test, type Page } from "@playwright/test";

/**
 * Genie on a phone (docs/design/BRIEF.md §7): below 860 px the cart leaves the page
 * and sits behind a bar above the input, which opens a bottom sheet.
 * Scripted model, local test server only.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");
test.use({ viewport: { width: 390, height: 844 } });

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`m${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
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
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("cart bar above the input opens a bottom sheet; no cart panel in the page", async ({
  page,
}) => {
  await signUp(page);
  await expect(page.getByTestId("cart-panel")).toHaveCount(0);
  await expect(page.getByTestId("mobile-cart-bar")).toHaveCount(0); // empty cart: no bar

  await say(page, "add D0001");
  const bar = page.getByTestId("mobile-cart-bar");
  // The chat follows the reply to the bottom, even as the cart bar and chips change the
  // layout (no false "New reply" pill over the summary's buttons).
  await say(page, "preview");
  await expect
    .poll(() =>
      page
        .getByTestId("messages")
        .evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight),
    )
    .toBeLessThan(80);
  await expect(page.getByRole("button", { name: "New reply" })).toHaveCount(0);
  await expect(bar).toContainText(/^1 dish · ₹[\d,.]+ .*View cart$/);
  expect(await noSideScroll(page)).toBe(true);

  await bar.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("cart-panel")).toContainText("Mysore Masala");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(bar).toBeFocused(); // focus goes back to the bar
});

test("on a short screen the chips hide so the input stays in view", async ({ page }) => {
  await signUp(page);
  await expect(page.getByTestId("input-chips")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(page.getByTestId("input-chips")).toBeHidden();
  await expect(page.getByLabel("Message Genie")).toBeInViewport();
  expect(await noSideScroll(page)).toBe(true);
});

test("scrolling up while Genie replies keeps your place and shows a New reply pill", async ({
  page,
}) => {
  await signUp(page);
  await say(page, "add D0001");
  await say(page, "preview"); // a long reply: enough to scroll
  const messages = page.getByTestId("messages");
  const fromBottom = () =>
    messages.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

  await page.getByLabel("Message Genie").fill("search dosa; slow");
  await page.getByRole("button", { name: "Send" }).click();
  await messages.hover();
  await page.mouse.wheel(0, -600); // the reader scrolls up while Genie works
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });

  const pill = page.getByRole("button", { name: "New reply" });
  await expect(pill).toBeVisible();
  expect(await fromBottom()).toBeGreaterThan(80); // not yanked down
  await pill.click();
  await expect.poll(fromBottom).toBeLessThan(80);
  await expect(pill).toHaveCount(0);
});
