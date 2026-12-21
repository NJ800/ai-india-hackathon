# Progress

Update at the end of every phase: what's done, what's verified (with the command), what's next, open issues.

| Phase                        | Status      | Verified by                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Scaffold & data            | done        | `pnpm lint && pnpm typecheck && pnpm test` (14 tests) `&& pnpm build`; dev `/` → 200                                                                                                                                                                                                                        |
| 2 DB, seed, auth, eval token | done        | `pnpm lint && pnpm typecheck && pnpm test` (131 tests) `&& pnpm build`; `pnpm db:migrate && pnpm db:seed` ×2; `next start` curl smoke of eval token / signup / me                                                                                                                                           |
| 3 Commerce core              | done        | `pnpm lint && pnpm typecheck && pnpm test` (257 tests) `&& pnpm build`; mutation check on CART_CHANGED / ACK_REQUIRED / idempotency; `next start` curl smoke of search → add → preview → ACK_REQUIRED → place → track                                                                                       |
| 4 MCP server                 | done        | `pnpm lint && pnpm typecheck && pnpm test` (282 tests) `&& pnpm build && pnpm test:e2e` (25 SDK e2e over HTTP); MCP Inspector CLI flow; legacy v1 SDK client check                                                                                                                                          |
| 5 Genie                      | done        | `pnpm lint && pnpm typecheck && pnpm test` (389 tests) `&& pnpm build && pnpm test:e2e` (24 + 1 local-only skip) `&& pnpm test:browser` (3, scripted model); gate mutation checks; Playwright MCP walkthrough. live Gemini (`gemini-3.5-flash-lite`) multi-turn order incl. over-budget double confirmation |
| 6 Evals                      | not started |                                                                                                                                                                                                                                                                                                             |
| 7 Deploy & docs              | not started |                                                                                                                                                                                                                                                                                                             |
| 8 Bonus                      | not started |                                                                                                                                                                                                                                                                                                             |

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

## Open issues

- (Phase 5) Live check done with gemini-3.5-flash-lite (2.5-flash is retired for new users; 3.5-flash returned 503 at the time). Phase 6 evals measure real ask-vs-act behaviour.
- (Phase 7) Set `APP_URL` (https) on Vercel; Genie calls `${APP_URL}/mcp`. Rate limits are per instance.

- (Phase 7) `/api/eval/token` lets anyone mint users, and the rate limit is per instance. Add a scheduled cleanup of `is_eval` users older than 7 days (guardrail review #2).

- Pricing decided: ₹20 flat delivery + 5% GST → cheapest ₹100 dessert totals ₹125, so "under ₹150" intents are achievable.
- Intent #6 "Spice House 7" names a restaurant that doesn't exist (R007 is "Dosa Junction 7", injected). The agent must say it wasn't found, not invent one.
- Default profile budget when it's omitted from `/api/eval/token`: ₹500 (implemented).
- Decided: MCP and REST money fields are `*_rupees`.

## Notes for next session

- Next: Phase 6 (evals): `pnpm eval` reusing `runGenieTurn` headlessly, with eval-token users, scripted follow-ups, DB-state judging, results JSON + README table. Needs a real LLM key in `.env`.
- Node is 22.14 locally; MCP Inspector@latest wants ≥22.23 (works, with an engine warning).
- Local dev: `pnpm db:migrate && pnpm db:seed` once (stop `pnpm dev` first: only one process can open `.pglite/`). `next start` locally needs `AUTH_SECRET` (production mode).
- The `eval` script doesn't exist yet (Phase 6).
- Tooling installed (docs/TOOLING.md). Pending your sign-in: Neon (Phase 2/7), Vercel (Phase 7). CI runs on first push.
