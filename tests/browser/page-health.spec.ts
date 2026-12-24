import { expect, test, type Page } from "@playwright/test";

/**
 * Every page, at desktop and phone size, in light and dark: no console errors or
 * warnings, no failed requests, no broken images, no sideways scroll and no dead
 * internal links. Needs no model, so it also runs against a deployment (BASE_URL).
 */

/** Browser and dev-server chatter that isn't about our pages. */
const NOISE = [/React DevTools/, /\[HMR\]/, /\[Fast Refresh\]/, /was preloaded using link preload/];

function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error" && m.type() !== "warning") return;
    if (NOISE.some((n) => n.test(m.text()))) return;
    problems.push(`console ${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message.slice(0, 300)}`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  return problems;
}

async function layoutProblems(page: Page): Promise<string[]> {
  // Scroll once through the page so lazy images load.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.waitForLoadState("networkidle").catch(() => {});
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1) {
      out.push(`sideways scroll: ${root.scrollWidth} > ${root.clientWidth}`);
    }
    for (const img of document.images) {
      if (img.complete && img.naturalWidth === 0) out.push(`broken image: ${img.currentSrc}`);
    }
    return out;
  });
}

const internalLinks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
      .filter((a) => a.origin === location.origin)
      .map((a) => a.pathname),
  );

const PUBLIC = ["/login", "/evals", "/credits", "/offline"];

for (const [size, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`every page is healthy (${size}, ${theme})`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(viewport);
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      const problems = watch(page);
      const found: string[] = [];
      const links = new Set<string>();

      const visit = async (path: string) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle").catch(() => {});
        found.push(...(await layoutProblems(page)).map((p) => `${path}: ${p}`));
        found.push(...problems.splice(0).map((p) => `${path}: ${p}`));
        for (const l of await internalLinks(page)) links.add(l);
      };

      for (const path of PUBLIC) await visit(path);

      const signup = await page.request.post("/api/auth/signup", {
        data: {
          email: `health${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`,
          password: "correct horse battery",
          diet: "veg",
          allergens: ["peanut"],
          city: "Bengaluru",
          budget: 600,
        },
      });
      expect(signup.status()).toBe(201);

      for (const path of ["/orders", "/cart"]) await visit(path); // empty states
      expect((await page.request.post("/api/cart", { data: { dish_id: "D0001" } })).ok()).toBe(
        true,
      );
      for (const path of ["/", "/restaurants/R001", "/cart", "/genie"]) await visit(path);

      const preview = await page.request.post("/api/orders/preview", { data: {} });
      const { confirmation_id } = (await preview.json()) as { confirmation_id: string };
      const placed = await page.request.post("/api/orders", { data: { confirmation_id } });
      expect(placed.status()).toBe(201);
      const { order_id } = (await placed.json()) as { order_id: string };
      for (const path of [`/orders/${order_id}`, "/orders"]) await visit(path);

      expect(found).toEqual([]);

      const dead: string[] = [];
      // One menu link stands for all: they share a route.
      const menus = [...links].filter((l) => l.startsWith("/restaurants/")).slice(0, 2);
      for (const l of [...links].filter((x) => !x.startsWith("/restaurants/")).concat(menus)) {
        const res = await page.request.get(l);
        if (res.status() >= 400) dead.push(`${l} → ${res.status()}`);
      }
      expect(dead).toEqual([]);
      await page.request.post(`/api/orders/${order_id}/cancel`, { data: {} });
    });
  }
}
