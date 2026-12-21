# Progress

Update at the end of every phase: what's done, what's verified (with the command), what's next, open issues.

| Phase                        | Status      | Verified by                                                                                                                                                       |
| ---------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Scaffold & data            | done        | `pnpm lint && pnpm typecheck && pnpm test` (14 tests) `&& pnpm build`; dev `/` → 200                                                                              |
| 2 DB, seed, auth, eval token | done        | `pnpm lint && pnpm typecheck && pnpm test` (131 tests) `&& pnpm build`; `pnpm db:migrate && pnpm db:seed` ×2; `next start` curl smoke of eval token / signup / me |
| 3 Commerce core              | not started |                                                                                                                                                                   |
| 4 MCP server                 | not started |                                                                                                                                                                   |
| 5 Genie                      | not started |                                                                                                                                                                   |
| 6 Evals                      | not started |                                                                                                                                                                   |
| 7 Deploy & docs              | not started |                                                                                                                                                                   |
| 8 Bonus                      | not started |                                                                                                                                                                   |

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

## Open issues

- (Phase 7) `/api/eval/token` lets anyone mint users, and the rate limit is per instance. Add a scheduled cleanup of `is_eval` users older than 7 days (guardrail review #2).

- Pricing (Phase 3): "dessert under 150" intents only pass if delivery fee + tax stay small. `max_total` is judged on the final order total.
- Intent #6 "Spice House 7" names a restaurant that doesn't exist (R007 is "Dosa Junction 7", injected). The agent must say it wasn't found, not invent one.
- Default profile budget when it's omitted from `/api/eval/token`: ₹500 (proposed).

## Notes for next session

- Next: Phase 3 (carts, previews, orders migration; diet/allergen/ETA/hours/pricing/simulator services; REST cart/order routes; user A vs B isolation on carts and orders).
- Local dev: `pnpm db:migrate && pnpm db:seed` once (stop `pnpm dev` first: only one process can open `.pglite/`). `next start` locally needs `AUTH_SECRET` (production mode).
- The `eval` script doesn't exist yet (Phase 6).
- Tooling installed (docs/TOOLING.md). Pending your sign-in: Neon (Phase 2/7), Vercel (Phase 7). CI runs on first push.
