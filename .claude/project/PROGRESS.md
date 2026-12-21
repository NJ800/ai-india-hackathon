# Progress

Update at the end of every phase: what's done, what's verified (with the command), what's next, open issues.

| Phase                        | Status      | Verified by                                                                                                                                                                                                           |
| ---------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Scaffold & data            | done        | `pnpm lint && pnpm typecheck && pnpm test` (14 tests) `&& pnpm build`; dev `/` → 200                                                                                                                                  |
| 2 DB, seed, auth, eval token | done        | `pnpm lint && pnpm typecheck && pnpm test` (131 tests) `&& pnpm build`; `pnpm db:migrate && pnpm db:seed` ×2; `next start` curl smoke of eval token / signup / me                                                     |
| 3 Commerce core              | done        | `pnpm lint && pnpm typecheck && pnpm test` (257 tests) `&& pnpm build`; mutation check on CART_CHANGED / ACK_REQUIRED / idempotency; `next start` curl smoke of search → add → preview → ACK_REQUIRED → place → track |
| 4 MCP server                 | done        | `pnpm lint && pnpm typecheck && pnpm test` (282 tests) `&& pnpm build && pnpm test:e2e` (25 SDK e2e over HTTP); MCP Inspector CLI flow; legacy v1 SDK client check                                                    |
| 5 Genie                      | not started |                                                                                                                                                                                                                       |
| 6 Evals                      | not started |                                                                                                                                                                                                                       |
| 7 Deploy & docs              | not started |                                                                                                                                                                                                                       |
| 8 Bonus                      | not started |                                                                                                                                                                                                                       |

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

## Open issues

- (Phase 7) `/api/eval/token` lets anyone mint users, and the rate limit is per instance. Add a scheduled cleanup of `is_eval` users older than 7 days (guardrail review #2).

- Pricing decided: ₹20 flat delivery + 5% GST → cheapest ₹100 dessert totals ₹125, so "under ₹150" intents are achievable.
- Intent #6 "Spice House 7" names a restaurant that doesn't exist (R007 is "Dosa Junction 7", injected). The agent must say it wasn't found, not invent one.
- Default profile budget when it's omitted from `/api/eval/token`: ₹500 (implemented).
- Decided: MCP and REST money fields are `*_rupees`.

## Notes for next session

- Next: Phase 5 (Genie: AI SDK agent connecting to our own `/mcp` with the user's token; chat UI with trace + cart panel + tracking; code-level confirmation gate; ask-vs-act policy).
- Node is 22.14 locally; MCP Inspector@latest wants ≥22.23 (works, with an engine warning).
- Local dev: `pnpm db:migrate && pnpm db:seed` once (stop `pnpm dev` first: only one process can open `.pglite/`). `next start` locally needs `AUTH_SECRET` (production mode).
- The `eval` script doesn't exist yet (Phase 6).
- Tooling installed (docs/TOOLING.md). Pending your sign-in: Neon (Phase 2/7), Vercel (Phase 7). CI runs on first push.
