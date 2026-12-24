import { expect, test } from "@playwright/test";

/** Redesign v3 phase 7: pages outside the shell share the brand bar; scene photos are credited. */

test("unknown page: branded 404 with a way back", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This page isn't on the menu" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Twiggy" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("img", { name: /street food stall/ })).toBeVisible();
});

test("credits list the scene photos with photographer and licence", async ({ page }) => {
  await page.goto("/credits");
  const credits = page.getByTestId("credits");
  for (const author of ["Saveurs Secretes", "Neha Srivastava", "Ravi Kant"]) {
    await expect(credits).toContainText(author);
  }
  await expect(credits.getByRole("link", { name: "Pexels License" }).first()).toHaveAttribute(
    "href",
    "https://www.pexels.com/license/",
  );
});
