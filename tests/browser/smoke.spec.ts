import { expect, test } from "@playwright/test";

test("signed-out visitors land on the sign-in page", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Sign in" })).toBeVisible();
});

// Also runs against a deployment (BASE_URL): it checks the demo account exists there.
test("the demo account on the sign-in page works", async ({ page }) => {
  await page.goto("/login");
  const hint = page.getByTestId("demo-account");
  const email = (await hint.locator("code").nth(0).textContent()) ?? "";
  const password = (await hint.locator("code").nth(1).textContent()) ?? "";
  expect(email).toContain("@");

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await expect(
    page.getByRole("heading", { name: "What are you craving in Bengaluru?" }),
  ).toBeVisible();
});
