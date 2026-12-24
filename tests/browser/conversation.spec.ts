import { expect, test, type Page } from "@playwright/test";

/**
 * Brief 2: a 6-turn Hinglish conversation resolved by context in code
 * (pick → quantity → milder swap → "wahi" → COD). Scripted model
 * (playwright.config.ts) follows the code notes; tools, gate, DB and UI are real.
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page
    .getByLabel("Email")
    .fill(`conv${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("1000");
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

test("bhook lagi hai, kuch teekha 300 tak → doosra wala → do kar do → kam teekha → wahi → cod karna", async ({
  page,
}) => {
  await signUp(page);

  await say(page, "bhook lagi hai, kuch teekha 300 tak");
  await expect(replies(page).last()).toContainText("Teekhe options:");
  await expect(replies(page).last()).toContainText("2. ");

  await say(page, "doosra wala");
  await expect(replies(page).last()).toContainText("1× ");
  await expect(replies(page).last()).toContainText("COD se order place karoon?");

  await say(page, "do kar do");
  await expect(replies(page).last()).toContainText("2× ");
  await expect(replies(page).last()).toContainText("COD se order place karoon?");

  await say(page, "thoda kam teekha wala hai kya?");
  const offer = replies(page).last();
  await expect(offer).toContainText(/Haan, .+ \(spice [0-5]\/5\) hai, ₹\d+\. Wahi le loon\?/);
  const mild = /Haan, (.+) \(spice/.exec((await offer.textContent()) ?? "")![1]!;

  await say(page, "theek hai wahi");
  await expect(replies(page).last()).toContainText(`2× ${mild}`);
  await expect(page.getByTestId("order-card")).toHaveCount(0); // "wahi" is not a yes

  await say(page, "cod karna");
  await expect(page.getByTestId("order-card")).toBeVisible();
  await expect(page.getByTestId("order-card")).toContainText(mild);
  await expect(page.getByTestId("chat-error")).toHaveCount(0);
});
