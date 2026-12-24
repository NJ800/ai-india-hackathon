import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Accessibility (docs/design/BRIEF.md §8): axe finds no serious or critical WCAG 2
 * A/AA violations on the main pages, in light and dark; and under reduced
 * motion nothing loops. Scripted model, local test server only (it places an
 * order to reach /orders/[id]).
 */
test.skip(!!process.env.BASE_URL, "scripted-model flow runs only against the local test server");

async function signUp(page: Page) {
  await page.goto("/login");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`a${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Diet").selectOption("veg");
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Budget per order (₹)").fill("5000");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await expect(page.getByRole("heading", { name: /^What are you craving in/ })).toBeVisible();
}

async function say(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByLabel("Message Genie").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
}

async function seriousViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

for (const theme of ["light", "dark"] as const) {
  test(`no serious axe violations on the main pages (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await signUp(page);

    // Genie with a summary card on screen, then a placed order.
    await page.goto("/genie");
    await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
    await say(page, "add D0001");
    await say(page, "preview");
    await expect(page.getByTestId("confirm-card").last()).toBeVisible();
    expect(await seriousViolations(page), "/genie").toEqual([]);
    await say(page, "yes");
    await expect(page.getByTestId("order-card")).toBeVisible();

    const history = await page.request.get("/api/orders/history?limit=1");
    const orderId = ((await history.json()) as { orders: { order_id: string }[] }).orders[0]!
      .order_id;

    for (const path of ["/", "/restaurants/R001", "/cart", `/orders/${orderId}`]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await seriousViolations(page), path).toEqual([]);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`no serious axe violations on the public pages (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    for (const path of ["/login", "/evals", "/credits"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await seriousViolations(page), path).toEqual([]);
    }
  });
}

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("nothing loops while Genie works", async ({ page }) => {
    await signUp(page);
    await page.goto("/genie");
    await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
    await page.getByLabel("Message Genie").fill("hang");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("genie-status")).toBeVisible();
    await page.waitForTimeout(500);
    const looping = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => a.playState === "running")
          .filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length,
    );
    expect(looping).toBe(0);
    await page.getByRole("button", { name: "Stop" }).click();
  });

  test("placing an order: no running animations and zero particles", async ({ page }) => {
    await signUp(page);
    await page.goto("/genie");
    await expect(page.getByRole("heading", { name: "Genie" })).toBeVisible({ timeout: 30_000 });
    const say = async (text: string) => {
      const before = await page.getByTestId("msg-assistant").count();
      await page.getByLabel("Message Genie").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
      await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
    };
    await say("add D0001");
    await say("preview");
    await say("yes");
    const card = page.getByTestId("confirm-card").last();
    await expect(card).toHaveAttribute("data-state", "placed");
    await expect(card.getByTestId("placed-note")).toBeVisible();
    await page.waitForTimeout(150);
    const state = await page.evaluate(() => ({
      running: document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .map((a) => (a as CSSAnimation).animationName ?? a.constructor.name),
      particles: [...document.querySelectorAll('[data-testid="celebrate"]')].reduce(
        (n, el) => n + el.childElementCount,
        0,
      ),
    }));
    expect(state.particles).toBe(0);
    expect(state.running).toEqual([]);
  });
});
