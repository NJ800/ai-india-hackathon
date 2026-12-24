import { expect, test } from "@playwright/test";

/** Redesign v3 phase 6: sign in and create account. */

test("sign in: show password, autocomplete, and Try the demo signs in", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByText("Tell Genie what you crave. You approve every order.").locator("visible=true"),
  ).toHaveCount(1);
  await expect(page.getByText("same tools as any MCP client")).toHaveCount(0);
  const password = page.getByLabel("Password");
  await expect(page.getByLabel("Email")).toHaveAttribute("autocomplete", "username");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await password.fill("secret-pass");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("try-demo").click();
  await expect(
    page.getByRole("heading", { name: "What are you craving in Bengaluru?" }),
  ).toBeVisible();
});

test("create account in two steps; step two takes focus; Back keeps what was typed", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await expect(page.getByText("Step 1 of 2 · Your account")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveAttribute("autocomplete", "new-password");
  await expect(page.getByLabel("Diet")).toHaveCount(0);
  // The browser's own checks hold step one (too-short password).
  await page.getByLabel("Email").fill(`two${Date.now()}@test.dev`);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Diet")).toHaveCount(0);

  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByText("Step 2 of 2 · What you eat")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What you eat" })).toBeFocused();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Password")).toHaveValue("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("jain");
  await page.getByLabel("City").selectOption("Pune");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: "What are you craving in Pune?" })).toBeVisible();
});
