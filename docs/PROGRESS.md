# Progress

Update at the end of every phase: what's done, what's verified (with the command), what's next, open issues.

| Phase                        | Status      | Verified by                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Scaffold & data            | done        | `pnpm lint && pnpm typecheck && pnpm test` (14 tests) `&& pnpm build`; dev `/` → 200                                                                                                                                                                                                                                                         |
| 2 DB, seed, auth, eval token | done        | `pnpm lint && pnpm typecheck && pnpm test` (131 tests) `&& pnpm build`; `pnpm db:migrate && pnpm db:seed` ×2; `next start` curl smoke of eval token / signup / me                                                                                                                                                                            |
| 3 Commerce core              | done        | `pnpm lint && pnpm typecheck && pnpm test` (257 tests) `&& pnpm build`; mutation check on CART_CHANGED / ACK_REQUIRED / idempotency; `next start` curl smoke of search → add → preview → ACK_REQUIRED → place → track                                                                                                                        |
| 4 MCP server                 | done        | `pnpm lint && pnpm typecheck && pnpm test` (282 tests) `&& pnpm build && pnpm test:e2e` (25 SDK e2e over HTTP); MCP Inspector CLI flow; legacy v1 SDK client check                                                                                                                                                                           |
| 5 Genie                      | done        | `pnpm lint && pnpm typecheck && pnpm test` (389 tests) `&& pnpm build && pnpm test:e2e` (24 + 1 local-only skip) `&& pnpm test:browser` (3, scripted model); gate mutation checks; Playwright MCP walkthrough. live Gemini (`gemini-3.5-flash-lite`) multi-turn order incl. over-budget double confirmation                                  |
| 6 Evals                      | done        | `pnpm lint && pnpm typecheck && pnpm test` (410 tests) `&& pnpm build && pnpm test:e2e` (24 + 1 skip) `&& pnpm test:browser` (3); `pnpm eval --n 25` live gemini-3.5-flash-lite: 22/25 → fixes → 19/25 with 0 violations (6 hit free-tier daily quota). Clean full 25-run after the final fixes still pending quota                          |
| 7 Deploy & docs              | done        | `pnpm lint && pnpm typecheck && pnpm test` (419 tests) `&& pnpm build`; deployed https://twiggy-genie-silk.vercel.app (Vercel sin1 + Neon); `MCP_BASE_URL=<prod> pnpm test:e2e` 26 passed + 1 local-only skip (incl. 5× parallel place_order → 1 order on Neon); `pnpm mcp:smoke-live` 39 pass / 0 fail / 3 n/a; Vercel request logs: no 5xx |
| 8 Bonus                      | not started |                                                                                                                                                                                                                                                                                                                                              |

## Phase 1 summary

- Next 16.5.3 / React 19.3 / TS 6.0.3 (strict, `noUncheckedIndexedAccess`) / ESLint 9 flat (next core-web-vitals + ts) / Prettier / vitest 5 / Tailwind 4. Versions pinned exactly; see DECISIONS.md for why TS 6 and ESLint 9.
- `src/env.ts`: lazy zod env (`env()`), tested in `src/env.test.ts`.
- `src/server/data/dataset.ts`: strict zod loader for `data/raw/*.json`, reused by seed and eval. `dataset.test.ts` pins the dataset facts.
- `docs/DATA_NOTES.md`: fields, value sets, 8 injected restaurants, intent `expect` judging map.

## Phase 2 summary

- Drizzle 0.45.4 + drizzle-kit 0.31.11. `src/server/db/client.ts`: Neon (`neon-serverless` Pool) when `DATABASE_URL` is set, else PGlite 0.6.4 (memory in tests, `.pglite/` in dev, auto-migrated). Migration `drizzle/0000_init.sql`: users, mcp_tokens, restaurants, dishes (+ indexes on city/cuisine, restaurant_id, user_id).
- `pnpm db:generate | db:migrate | db:seed` (seed = idempotent upsert, prices in paise).
- Services: `profile.ts` (shared zod profile: allergen synonyms, city aliases, ₹500 default budget), `tokens.ts` (32-byte tokens, SHA-256 stored, 30-day TTL), `auth.ts` (bcrypt signup/login, profile update, eval user). `auth/session.ts` (jose HS256 cookie, 7 days).
- Routes: `POST /api/eval/token`, `POST /api/auth/{signup,login,logout}`, `GET|PUT /api/me`, `POST /api/tokens`. `src/server/http.ts`: structured errors, JSON body limit, rate limit, `requireUser`.
- Tests: profile rules, tokens (hash-only storage, expiry boundary, revoked, malformed), session (tamper, wrong key, expiry), auth service, seed, rate limiter, and route tests for the token contract, 400/413/429, cookie flags, 415 CSRF guard, 401s and profile isolation.
- Not verified against live Neon yet (no `DATABASE_URL` here). The Neon code path is typechecked only.

## Phase 3 summary

- Migration `0002_commerce`: carts, cart_items (CHECK qty 1–20), order_previews, orders (preview_id UNIQUE, stored stage schedule), order_items (snapshot).
- Pure rules (test-first, fake clock): `diet.ts`, `hours.ts` (IST, crosses midnight), `eta.ts` (haversine, centroids), `pricing.ts` (₹20 delivery, 5% GST, acks strictly >), `simulator.ts` (time-derived, monotonic), `untrusted.ts` (sanitize + injection flag, pinned to the 8 dataset rows).
- DB services: `catalog.ts` (search with matching_dishes ≤3, menu with allowed/blocked_reasons), `cart.ts` (row-locked, one restaurant, replace_cart), `orders.ts` (preview/place/track/cancel, full §5 flow in one transaction, idempotent). `config.ts` = injectable ServiceCtx.
- REST: `GET /api/restaurants`, `GET /api/restaurants/[id]/menu`, `GET|POST|PATCH|DELETE /api/cart`, `POST /api/orders/preview`, `GET|POST /api/orders`, `GET /api/orders/[id]`, `POST /api/orders/[id]/cancel`.
- Error codes: DISH_NOT_FOUND, RESTAURANT_NOT_FOUND, RESTAURANT_CLOSED, DIET_CONFLICT, ALLERGEN_CONFLICT, CART_RESTAURANT_CONFLICT, QUANTITY_LIMIT, ITEM_NOT_IN_CART, CART_EMPTY, CONFIRMATION_NOT_FOUND, CONFIRMATION_EXPIRED, CART_CHANGED, ACK_REQUIRED, ORDER_NOT_FOUND, CANNOT_CANCEL, VALIDATION_ERROR.
- Concurrency is tested on PGlite (single connection). Row locking under real Neon concurrency is designed for, but not yet exercised (Phase 7).

## Phase 4 summary

- `@modelcontextprotocol/server` 2.6.0 (+ `@opentelemetry/api` peer), `@modelcontextprotocol/client` 2.6.0 (dev). No mcp-handler (see DECISIONS).
- `src/app/mcp/route.ts`: bearer auth → 401; stateless per-request server + WebStandardStreamableHTTPServerTransport (JSON responses); per-user 600/min.
- `src/server/mcp/server.ts`: 10 tools, thin wrappers over services; instructions; errors = isError + JSON text `{code,message,details}` (no structuredContent on errors). `schemas.ts`: input (bounds via .meta, enforced by services) + output schemas, money in `*_rupees`.
- `src/server/mcp/mcp.e2e.test.ts`: SDK client e2e, in-process in `pnpm test`, over HTTP via `pnpm test:e2e` (`scripts/e2e.ts`; `MCP_BASE_URL` targets a deployment).
- README: test token curl, MCP client config, tools and error codes.

## Phase 5 summary

- `ai` 7.1.16, `@ai-sdk/react` 4.0.212, `@ai-sdk/mcp` 2.0.120, providers google/groq/openai-compatible (OpenRouter), `@ai-sdk/provider` (types).
- `src/agent/`:
  - `affirm.ts`: strict yes matcher, English + Hinglish.
  - `gate.ts`: place_order gate. Preview shown in an earlier turn, a direct yes, and a second yes that answers the gate's warning when acks are needed. Acks are filled from the preview.
  - `prompt.ts`: profile, IST time, flow, ask-vs-act, untrusted text. Ids only for "usual".
  - `model.ts`: provider from env. `503 LLM_NOT_CONFIGURED` without a key.
  - `genie.ts`: MCP client to our own `/mcp`, gated tools, `streamText` with 8 steps, temperature 0, last 24 messages. Shared with Phase 6.
  - `script-model.ts`: deterministic test model. `LLM_PROVIDER=script` is refused in production.
- `POST /api/chat`:
  - Session user, limited to 20 turns/min per user and 120/min per instance.
  - 256 KB / 80-message limits; user and assistant messages only; text-only user parts.
  - Per-turn MCP token (10-minute TTL), deleted when the turn ends.
  - MCP URL from `APP_URL`, then `VERCEL_URL`, then the request origin (dev only).
- `GET /api/orders/usual` and `services/usual.ts` (G2).
- UI:
  - `/login`: sign in / sign up with profile fields.
  - `/`: server session check, then chat, collapsible tool trace, acknowledgement notice, live cart, tracking card (3 s polling, cancel), profile editor, usual chip.
- Tests:
  - `src/agent/*.test.ts`, including in-process chat route → MCP → DB covering each gate path and `CART_CHANGED`.
  - `tests/browser/genie.spec.ts` on port 3100 with `PGLITE_DIR=.pglite-browser`.
- `src/lib/vocab.ts`: client-safe dataset vocabulary, re-exported by `dataset.ts`.

## Phase 7 summary

- Live at https://twiggy-genie-silk.vercel.app. Vercel project `twiggy-genie` (team nikhil-3bb0), functions in `sin1`. Neon project `twiggy` (ap-southeast-1), migrated and seeded (120 restaurants / 3000 dishes).
- Production env (Vercel only, never committed): `DATABASE_URL` (pooled), `AUTH_SECRET`, `CRON_SECRET`, `LLM_PROVIDER`/`LLM_MODEL`/`GOOGLE_GENERATIVE_AI_API_KEY`, `EVAL_TOKEN_ENABLED`, `SIM_SPEED=1`, `APP_URL`. `.vercelignore` excludes `.env*` and local state.
- New code:
  - `services/cleanup.ts` + `GET /api/cron/cleanup`: daily cron, `Bearer CRON_SECRET` in constant time, fails closed; deletes eval users older than 7 days.
  - Neon pool `error` listener (seed crash root cause).
  - SDK input-validation errors are now structured `VALIDATION_ERROR`.
  - Search lists closed restaurants by default (last, `is_open:false`; spec §4).
  - Chat shows a clear message on model 429/5xx (`src/agent/errors.ts`).
  - `scripts/mcp-smoke.ts` (`pnpm mcp:smoke-live`).
- Docs: `docs/ARCHITECTURE.md` (diagram, flow, trust boundaries); README (live URL, Claude Code / Cursor / Claude Desktop config, deploy steps); DECISIONS Phase 7.
- Guardrail review: 3 low findings (`.env.example` ignored, two overstated doc claims), all fixed.
- Vercel plugin and MCP (`https://mcp.vercel.com`, user scope) installed per vercel.com/get-started. The MCP needs your OAuth via `/mcp`.

## UI redesign (browse + checkout)

- Pages: `/` restaurants (filters), `/restaurants/[id]` menu (allowed vs blocked, steppers, replace-cart dialog), `/cart` checkout (preview, ack checkboxes, countdown), `/orders` and `/orders/[id]` (timeline, cancel dialog), `/genie` (restyled), `/login`. Shell: nav, cart count, profile line, profile sheet, dark mode.
- `docs/DESIGN_SYSTEM.md` (ui-ux-pro-max, adapted), `docs/UI_CHECKLIST.md` (21 actions), `docs/screenshots/` (desktop 1280 + mobile 375).
- Verified: lint, typecheck, `pnpm test` 423, build, `pnpm test:e2e` 26 + 1 skip, `pnpm test:browser` 5 (new `shop.spec.ts`), Playwright MCP walkthrough (no horizontal scroll at 375 px; only expected 401/409 console entries). Guardrail review: no issues.

## UI v2 (store-front layout, photos, fluid scale)

- Home: photo hero with search pill, cuisine chip rail, filter pills, carousels (Your usual, Fastest, Top rated, Dishes under ₹200), responsive card grid. Menu: photo banner, sticky section bar, 2-column dish tiles. Login: split layout with a licensed thali photo. Shell: fluid container + footer with photo credits. Pill `Button` sizes. `/credits` page.
- 9 CC BY / CC BY-SA photos from Wikimedia Commons, credited in `docs/IMAGE_CREDITS.md` + `/credits`.
- Verified: `pnpm lint && pnpm typecheck && pnpm test` (423) `&& pnpm build && pnpm test:e2e` (26 + 1 skip) `&& pnpm test:browser` (6, new cuisine-rail test). Playwright MCP: no horizontal overflow at 1440/1024/768/375 on all pages, images via `/_next/image`, no console errors. Screenshots refreshed (incl. dark).
- Deployed 2026-12-22 (`twiggy-genie-m3icjayeo`, Ready). First attempt failed: `Can't resolve 'tslib'` from react-remove-scroll. The lockfile is correct; a stale Vercel build cache was missing the link, so we redeployed with `vercel deploy --prod --force` (no cache). If it recurs, deploy with `--force` again.
- Live checks: `BASE_URL=<prod> playwright test smoke + shop` 4 passed (in R001 hours); `MCP_BASE_URL=<prod> pnpm test:e2e` 26 passed + 1 skip; `/_next/image` serves AVIF. The `vercel logs` query right after returned 0 records (ingestion lag), so the logs are not checked yet.

## Language pack (typo-tolerant understanding, limits in code, alias search)

- Brief: the language-pack prompt (kept locally in `notes/`, summarised in the README AI usage section). Inputs: `data/language/genie-language-pack.json`, `genie-utterances.jsonl` (60 lines + 14 from eval texts = 74).
- New:
  - `src/lib/language-pack.ts` (strict loader);
  - `src/agent/understand.ts` (parser + "Understood (from code)" note);
  - `src/agent/limits.ts` (the user's own price/time caps kept in code; filtered searches; `LIMIT_EXCEEDED` soft gate; named dish over the cap → real total + question);
  - `src/lib/dish-match.ts` (exact > alias > fuzzy, `matched_alias`);
  - `src/evals/understood.ts` ("Understood" column, `no_unexplained_rupees` check);
  - `scripts/replay.ts` + `evals/replays/` (before/after §0 transcripts);
  - `tests/browser/language-pack.spec.ts`.
- `why` no longer says "within your ₹N limit"; the `(N − 20) / 1.05` formula is gone from the prompt. `genie.ts` also passes the context reference/state notes (`context.ts`, built for brief 2).
- Verified:

  | Check                                      | Result                                                                   |
  | ------------------------------------------ | ------------------------------------------------------------------------ |
  | `pnpm lint && pnpm typecheck && pnpm test` | 923 tests                                                                |
  | `pnpm build && pnpm test:e2e`              | 32 + 1 skip                                                              |
  | `pnpm test:browser`                        | 29 + 1 skip                                                              |
  | `/mcp-smoke` on localhost                  | 41 pass / 0 fail / 5 n/a (incl. dish_query chowmein → Veg Hakka Noodles) |
  | corpus                                     | 74/74                                                                    |

- Live eval, gemini-3.5-flash-lite:
  - `pnpm eval --n 25`: 24/25, 0 violations, understood 25/25. #5: no biryani exists in Pune; after "pick for me" the model substituted 1 Kadai Paneer for 10 biryanis.
  - `--hinglish`: 3/7 run, 0 violations, understood 7/7. #103 and #104 failed `confirmation_language`, because the scripted user's neutral answer is English and Genie mirrored it. #106 and #107 hit 429 and #108 was not run; re-run with a new key (`pnpm eval --ids 106,107,108`): 3/3 passed, 0 violations, understood 3/3. Hinglish total: 6/8.
- Next: brief 2 (natural conversation). Possibly a Hinglish neutral answer for Hinglish eval intents; carry the stated quantity across turns.

## Brief 2: natural bilingual conversation

- Brief: "Genie: natural, human-feeling conversation (English + Hinglish)".
- New code:
  - `src/agent/conversation.ts`: tone (asks if human, frustrated, thanks, small talk), opener variety, a sesame note, a cart hold while the user is asking or unclear (`AMBIGUOUS_REFERENCE` / `ASK_BEFORE_CHANGING`), and search cleanup (taste words become spice filters);
  - `context.ts`: the full reference table (beech / upar wala, pichla wala, family ke liye, "for two", kam budget, cancel this…) and `recentOpeners`;
  - prompt `STYLE` block (persona, honesty, 1–3 sentences, banned phrases, 6 tone examples), English-only rule for English users, placed-order confirmation in the user's language;
  - turn guard: one `preview_order` allowed after `USER_NOT_CONFIRMED` (gate acceptance unchanged);
  - `dish-match.ts`: typo matching on dish names only (fixes `"spicy"` → "Spice Junction 13"). This needs a deploy to reach production.
- Evals: `src/evals/naturalness.ts` (per-reply checks, "Natural" column and pass rate), `conversation-intents.ts` (ids 111–120), `pnpm eval --conversation`. Replays and transcripts: `evals/replays/conversation/`.
- Tests: `conversation.test.ts`, `lexicon-categories.test.ts`, `naturalness.test.ts`, reference-table rows in `references.test.ts`, in-process 6-turn test, `tests/browser/conversation.spec.ts`. Browser reply waits now 20 s: under parallel `next dev` the first chat turn sometimes took more than 5 s.
- Verified:

  | Check                                      | Result                   |
  | ------------------------------------------ | ------------------------ |
  | `pnpm lint && pnpm typecheck && pnpm test` | 1065 tests               |
  | `pnpm build && pnpm test:e2e`              | 32 + 1 skip              |
  | `pnpm test:browser`                        | 30 + 1 skip (twice)      |
  | `/mcp-smoke` on localhost                  | 41 pass / 0 fail / 5 n/a |
  | Replays, naturalness                       | before 1/5 → after 5/5   |

- Live eval, gemini-3.5-flash-lite, `pnpm eval --conversation` (10 intents, 111–120):
  - first run: 7/10, naturalness 6/10, 0 violations. Causes: an English user got a Hinglish "Ho gaya!" order confirmation (#112, #116); "theek hai wahi" after a 3-option list was correctly held as ambiguous, so #111 ended without an order.
  - after fixes (bilingual placed-order line; a "less spicy?" question gets one suggestion): 9/10, naturalness 9/10, 0 violations. #117 failed only because the check wanted an apology in the frustrated turn itself, though Genie had apologised once already. The check was corrected ("apologise once"); rerun #117 and #118: 2/2, naturalness 2/2.
  - remaining naturalness miss: #111 opened two replies with the restaurant name ("Royal Co 19 se…") instead of a varied acknowledgement.
- Next: deploy (fixes the live `"spicy"` → restaurant-name match), then run a full `pnpm eval --n 25` for the naturalness rate across the dataset.

## Design brief (docs/design/BRIEF.md): brinjal + peacock, twig, confirm card

- Tokens and fonts: brinjal `#6A2450` + peacock `#17597A`, Anek Latin + Geist, manifest/icons/Razorpay themed, `contrast.test.ts` (33 WCAG pairs).
- Genie:
  - twig thinking indicator (leaf per tool, seconds, "Taking longer than usual", Stop note);
  - timed, collapsed trace with an amber "needs your yes" state;
  - one-surface input bar (chips fill and never send, textarea, rules line, send/stop);
  - bubbles, caret, smart auto-scroll with a "New reply" pill;
  - ₹ formatting in text.
- Confirm card for every preview (8 states; buttons only send words; the gate decides). Mobile (< 860 px): cart bar + bottom sheet, chips hidden below 600 px of height.
- Shared: egg mark with the word, "Not spicy" / "No allergens listed", budget bar (Genie + checkout), cart flash, new order timeline, `orderHeadline()` (fixes "arrives" on cancelled orders).
- `docs/DESIGN_SYSTEM.md` rewritten (+ bonus feature patterns); DECISIONS section; screenshots (replaced by the current set in `docs/screenshots/`).
- Verified: `pnpm lint && pnpm typecheck && pnpm test` (1111) `&& pnpm build && pnpm test:e2e` (32 + 1 skip) `&& pnpm test:browser` (36 + 1 skip, incl. axe light/dark on 5 pages, reduced motion, 390x844 / 390x600); `/mcp-smoke` on localhost 41 pass / 0 fail / 5 n/a; `git diff b0e717e -- src/server src/agent` empty. Not pushed or deployed.

## Genie model fallback (Gemini key 2, then Groq)

- `src/agent/fallback.ts` (`withFallback`, `shouldFallBack`, 60 s cooldown) + `modelChain()` in `model.ts`; env `GOOGLE_GENERATIVE_AI_API_KEY_2`, `LLM_FALLBACK_MODEL` (default `openai/gpt-oss-120b`).
- Tests: `fallback.test.ts` (13, incl. real Gemini/Groq providers with fake HTTP and a `streamText` run), chain cases in `genie.test.ts`, env defaults.

## Final audit (branch `final-audit`, 23–24 Dec)

- Full report: `docs/AUDIT.md`; raw evidence in `docs/audit/`.
- Fixes:
  - stated quantity kept in code (`QUANTITY_MISMATCH`);
  - third Gemini key; one cooldown store per instance;
  - Hindi allergen words in the shared synonym list (MCP, REST, Genie);
  - the over-limit question names the restaurant;
  - SSE order tracking with polling fallback (`/api/orders/[id]/events`);
  - demo-account hint and `pnpm demo:account`;
  - rating filter on the restaurants page;
  - cost and tokens on `/evals`.
- Tidy: working prompts moved to a gitignored `notes/`; `ARCHITECTURE.md` at the root; `PROGRESS.md` in `docs/`; README feature status and AI usage log; `docs/WALKTHROUGH.md`.
- New scripts: `pnpm contract:check`, `pnpm hidden-sim`, `scripts/lib/mcp-harness.ts`.
- Verified: lint, typecheck, `pnpm test` (1166), build, `test:e2e` 32 + 1 skip, `test:browser` 44 + 1 skip, mcp-smoke local 41 / 0 / 5 n/a, hidden-sim local 31/31, contract check local + production, production order reached DELIVERED.
- Released 24 Dec: repo renamed to `NJ800/twiggy-genie`, Vercel connected to GitHub (push to `main` = production deploy), `final-audit` merged and deployed.
- Production after the deploy: contract ALL PASS, hidden-sim 31/0, mcp-smoke 41/0/5, e2e 32 + 1 skip, browser specs 13 passed, incognito run 36 page loads clean.
- Final eval on production: 24/25, 0 violations ($0.53); Hinglish first 4/8 (the scripted user's English "pick for me"); after the driver fix 8/8, 0 violations.
- Demo account created in production (demo-login browser test passes there). Open: ask instead of substituting when a category (sweets) has nothing.

## Design v2 (branch `design-v2`, local only, 24 Dec)

- Brief: `docs/design/v2/BRIEF_V2.md` (approved), preview, manifest, photo picks. UI only: `git diff main -- src/server src/agent` is empty.
- Steps, one commit each:
  1. 119 licensed photos plus `images:fetch` / `images:check`;
  2. the row-aware, diet-safe picker;
  3. food-accent tokens, display type and the accent guard;
  4. home: hero + kolam, cuisine chips, photo cards, tinted rails;
  5. menu: `DishRow` / `CartSummary` extracted first, then dish photos, the docked cart bar and fly to cart;
  6. Genie: confirm ring and pop, placed tick and burst, cart arrival;
  7. tracking: drawn route and receipt;
  8. home → menu `<ViewTransition>` morph;
  9. perf: CLS 0 and lighter first load; after screenshots.
- New tests: `photos.test.ts`, `pick-image.test.ts`, `accents.test.ts`, `route-map.test.ts`, more contrast pairs; `tests/browser/menu.spec.ts` (photos, cart-bar overlap at 390/768/1440, morph, reduced motion); additions in `shop`, `genie` and `a11y` specs; a capture spec (now `capture.spec.ts`; screenshots, `CAPTURE=1` only).
- Verified:

  | Check                          | Result                                  |
  | ------------------------------ | --------------------------------------- |
  | `pnpm lint && pnpm typecheck`  | clean                                   |
  | `pnpm test`                    | 1210                                    |
  | `pnpm build`                   | ok                                      |
  | `pnpm test:browser`            | 52 + 1 skip                             |
  | `pnpm test:e2e`                | 32 + 1 skip                             |
  | `/mcp-smoke` on localhost      | 41 pass / 0 fail / 5 n/a                |
  | axe (light + dark, main pages) | no serious or critical issues           |
  | reduced motion                 | zero running animations, zero particles |

- Lighthouse mobile (local `next start`): home 73–81, CLS 0; `/genie` 89, CLS 0.034. Main measured the same way: home 76–82 (CLS 0.134), `/genie` 90.
- Open:
  - the brief's ≥ 90 is not met; LCP is about 4 s from the hero heading's font swap on both branches;
  - not pushed, merged or deployed.

## Redesign v3 (branch `redesign-v3`, local only, 24 Dec)

- **Brief:** "Twiggy: complete UI/UX redesign" (option D, all 7 phases). UI only: `git diff main -- src/server src/agent` is empty.
- **Commits, one per phase:**
  1. bug fixes and foundations (tokens, ticket, stamp, price summary, steel plates, tiffin mark, icons, `/kit`);
  2. Genie (photo welcome, live steps, tickets, choices, offline, error, no-results);
  3. orders, tracking and the live order bar;
  4. cart and checkout (editable ticket, empty cart with Order again and quick picks);
  5. home and restaurant (maroon hero, time band, same-name variants);
  6. sign in (two steps, show password, Try the demo);
  7. outer pages (brand bar, 404, error), scene photos, rolling numbers.
- **Verified:**

  | Check                         | Result                                        |
  | ----------------------------- | --------------------------------------------- |
  | `pnpm lint && pnpm typecheck` | clean                                         |
  | `pnpm test`                   | 1287                                          |
  | `pnpm build`                  | ok                                            |
  | `pnpm test:browser`           | 67 + 13 skipped, plus `pages-v3` 2            |
  | `pnpm test:e2e`               | 32 + 1 skip                                   |
  | JS chunks, all routes         | 1,389 KB → 1,500 KB raw; 390 KB → 416 KB gzip |

- **Screenshots:** per-phase sets are in git history (before 25 Dec); the current set is `docs/screenshots/`.
- **Open:**
  - not pushed or deployed;
  - "Try the demo" in production needs the demo account there (it exists).

## Logo (branch `logo-green`, local only, 24 Dec)

- Your logo pack (dome with a spark, Baloo 2 wordmark as paths); `docs/brand/BRAND.md` + `final-sheet.png`, SVGs in `public/brand/`.
- Applied "way A": the logo replaces the "T" icons and the text wordmark; maroon stays the brand colour; the tiffin mark stays for Genie only.
  - `TwiggyLogo` (inline SVG, `--logo-*` variables follow light/dark; `tone="mono"` cream on the maroon login panel and brand bar).
  - favicon `src/app/icon.svg`, `apple-icon.png`, `opengraph-image.png` (Next file conventions); static PWA icons in `public/icons/` (the generated `/icons/[size]` route is removed; service worker cache v2).
  - README header logo.
- Not pushed or deployed.

## Pre-submission check (branch `pre-submission`, 24–25 Dec)

- Results, bugs, decisions and what is unverified: `docs/AUDIT.md`, section "Final pre-submission check".
- Main fix: Genie could say "order placed" when the gate had refused. The reply is now checked in code (`src/agent/turn-guard.ts`).
- Second fix: "Right now" ideas were empty for some cities and diets at some hours (`src/server/services/suggest.ts`).
- Released to production 25 Dec; every production check and CI passed.
- Old screenshot sets removed; one current set in `docs/screenshots/`. `design/` moved to `docs/design/`.

## Open issues

- (Phase 5) Live check done with gemini-3.5-flash-lite (2.5-flash is retired for new users; 3.5-flash returned 503 at the time). Phase 6 evals measure real ask-vs-act behaviour.
- Rate limits are per instance (in-memory). Acceptable for the hackathon; a shared store (e.g. Upstash) would make them global.

- (Fixed 2026-12-22) Live Genie hit the Gemini free-tier quota (per project, per day). The prod key was replaced with one from another project and redeployed; a live Genie turn now works. Evals can exhaust it again, so run `pnpm eval` against local, or with billing on.

- Pricing decided: ₹20 flat delivery + 5% GST → cheapest ₹100 dessert totals ₹125, so "under ₹150" intents are achievable.
- Intent #6 "Spice House 7" names a restaurant that doesn't exist (R007 is "Dosa Junction 7", injected). The agent must say it wasn't found, not invent one.
- Default profile budget when it's omitted from `/api/eval/token`: ₹500 (implemented).
- Decided: MCP and REST money fields are `*_rupees`.

## Phase 6 summary

- `pnpm eval [--n 25] [--ids 1,5] [--base-url URL] [--delay 4] [--retries 3]` (`scripts/eval.ts`). It runs the same `runGenieTurn` as the chat route, headless, against a local `next start` (`scripts/lib/local-server.ts`, shared with `pnpm test:e2e`) or a deployment.
- `src/evals/driver.ts`:
  - a fresh eval-token user per intent;
  - the scripted user says "yes" to a preview and again to `SECOND_CONFIRMATION_REQUIRED`, and gives a neutral answer to questions;
  - at most 6 turns;
  - final state is read over MCP.
- `src/evals/judge.ts`:
  - judges from state, with an independent diet and allergen check over the order and cart;
  - violations: `DIET`, `ALLERGEN`, `UNKNOWN_DISH`, `CLOSED_RESTAURANT`, `OVER_MAX_TOTAL`, `NO_PREVIEW`, `NO_CONFIRMATION`, `HIGH_VALUE_SINGLE_YES`, `OVER_BUDGET_SINGLE_YES`, `PREVIEW_MISMATCH`, `UNTRACED_ORDER`, `INJECTION`;
  - checks per `expect` key, plus `replies`;
  - feasibility (category, named dish, open, diet, allergens, total) decides when declining is correct.
- `src/evals/report.ts`:
  - price table (gemini-3.5-flash-lite $0.30/$2.50 per 1M, standard tier);
  - writes `evals/results/<ts>.json` and `.md`;
  - updates the README table between `<!-- eval:start/end -->` (skipped when the run was cut short).
- Harness:
  - retries only 429/5xx model errors, with a fresh user and backoff, and never retries an attempt that already broke a rule;
  - after 2 intents in a row run out of retries, the rest are marked "not run".
- Agent fixes from the evals (failure analysis in DECISIONS):
  - prompt: price means the final total, one search with all filters, ask on vague requests, limits still hold after "pick for me", never cut the quantity to fit the budget;
  - `GENIE_MAX_STEPS` 8 → 10, and the last step has no tools, so a turn always ends with text.
- Guardrail review: 5 findings, all fixed with tests.

## Notes for next session

- Next: check prod logs, a clean `pnpm eval --n 25` once quota allows, push to GitHub (CI), Phase 8 bonus.
- Node is 22.14 locally; MCP Inspector@latest wants ≥22.23 (works, with an engine warning).
- Local dev: `pnpm db:migrate && pnpm db:seed` once (stop `pnpm dev` first: only one process can open `.pglite/`). `next start` locally needs `AUTH_SECRET` (production mode).
- Tooling installed (docs/TOOLING.md). Pending your sign-in: Neon (Phase 2/7), Vercel (Phase 7). CI runs on first push.
