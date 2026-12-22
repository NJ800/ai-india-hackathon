import { expect, test } from "@playwright/test";

/** Installable app (manifest, icons, offline page) and the public /evals page. No sign-in needed. */

test("manifest and icons make the app installable", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = (await res.json()) as {
    name: string;
    start_url: string;
    display: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(m).toMatchObject({ short_name: "Twiggy", start_url: "/", display: "standalone" });
  expect(m.icons.map((i) => i.sizes)).toEqual(["192x192", "512x512", "512x512"]);
  expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const icon of m.icons) {
    const img = await request.get(icon.src);
    expect(img.ok(), icon.src).toBe(true);
    expect(img.headers()["content-type"]).toBe("image/png");
  }
  expect((await request.get("/icons/64")).status()).toBe(404);

  const sw = await request.get("/sw.js");
  expect(sw.ok()).toBe(true);
  expect(await sw.text()).toContain('const OFFLINE_URL = "/offline"');
});

test("the offline page is public and holds no user data", async ({ page }) => {
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/");
});

test("/evals is public and shows the latest runs and the full history", async ({ page }) => {
  await page.goto("/evals");
  await expect(page.getByRole("heading", { name: "How Genie scores" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Latest full run/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest Hinglish run" })).toBeVisible();
  const first = page.getByTestId("eval-result").first();
  await first.locator("summary").click();
  await expect(first).toContainText("User:");
  await expect(first).toContainText("Genie:");
  expect(await page.getByTestId("eval-history").locator("tbody tr").count()).toBeGreaterThan(1);
});

// The service worker registers only in production builds, so this runs against a deployment.
test("offline: a page that can't load shows the offline page", async ({ page, context }) => {
  test.skip(!process.env.BASE_URL, "service worker is production-only");
  await page.goto("/login");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the service worker
  await context.setOffline(true);
  await page.goto("/orders");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
});
