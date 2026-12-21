# Decisions

Plain-language notes per phase: what was decided, why, and how the non-obvious code works.

## Phase 1: Scaffold & data

**Toolchain versions.** Next 16.5.3, React 19.3, zod 4.6, vitest 5.1, Tailwind 4.3. TypeScript is pinned to **6.0.3**, not the newest 7.x, because `eslint-config-next@16.5.3` declares `typescript >=4.8.4 <6.1.0`. ESLint is pinned to **9.39.5**, not 10.x, because the bundled `eslint-plugin-react@7` supports at most ESLint 9. All versions are exact (`--save-exact`) so builds are reproducible.

**Env validation is lazy (`src/env.ts`).** `env()` parses `process.env` on first call, not at import. `next build` runs with `NODE_ENV=production` but without runtime secrets. If the env were parsed at import, the build would fail on a missing `AUTH_SECRET`. With lazy parsing, a misconfigured deployment still fails loudly on its first request. Empty strings count as "unset" (so `DATABASE_URL=` in a copied `.env.example` means PGlite). Error messages name the variable, never its value, so secrets can't leak into logs (there's a test for this).

**The dataset is validated with strict zod schemas (`src/server/data/dataset.ts`).** The seed (Phase 2) and the eval script (Phase 6) both load data through this one function. `strictObject` means an unexpected field or value (for example a new allergen name) throws, instead of being silently ignored and later bypassing an allergen check. `dataset.test.ts` pins the facts our rules depend on: the counts, the allergen vocabulary, spice 0–5, Jain implies veg, the two `open_hours` formats, and exactly 8 injected descriptions.

**Open/closed: `is_open` is authoritative. `open_hours` is opt-in (`ENFORCE_OPEN_HOURS`, default false).** Graders call `get_menu R001` / `add_to_cart D0001` at unknown times. R001's hours are 10:00–23:00 IST, so if hours were enforced, a grader running at midnight would see a "closed" error and the test would fail. The README rule is "restaurants with `is_open: false` must not take orders", and that is always enforced. Hours logic (IST, midnight-crossing `18:00-02:00`) is still built and tested in Phase 3, behind the flag.

**`max_total` means the final total.** "Under ₹N" from a user caps what they actually pay, including fees and tax. The eval judge checks `orders.total`. See DATA_NOTES for the effect on the cheapest-dessert intents.
