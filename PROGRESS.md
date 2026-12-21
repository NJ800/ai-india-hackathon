# Progress

Update at the end of every phase: what's done, what's verified (with the command), what's next, open issues.

| Phase                        | Status      | Verified by                                                                  |
| ---------------------------- | ----------- | ---------------------------------------------------------------------------- |
| 1 Scaffold & data            | done        | `pnpm lint && pnpm typecheck && pnpm test` (14 tests) `&& pnpm build`; dev `/` → 200 |
| 2 DB, seed, auth, eval token | not started |                                                                              |
| 3 Commerce core              | not started |                                                                              |
| 4 MCP server                 | not started |                                                                              |
| 5 Genie                      | not started |                                                                              |
| 6 Evals                      | not started |                                                                              |
| 7 Deploy & docs              | not started |                                                                              |
| 8 Bonus                      | not started |                                                                              |

## Phase 1 summary

- Next 16.5.3 / React 19.3 / TS 6.0.3 (strict, `noUncheckedIndexedAccess`) / ESLint 9 flat (next core-web-vitals + ts) / Prettier / vitest 5 / Tailwind 4. Versions pinned exactly; see DECISIONS.md for why TS 6 and ESLint 9.
- `src/env.ts`: lazy zod env (`env()`), tested in `src/env.test.ts`.
- `src/server/data/dataset.ts`: strict zod loader for `data/raw/*.json`, reused by seed and eval. `dataset.test.ts` pins the dataset facts.
- `docs/DATA_NOTES.md`: fields, value sets, 8 injected restaurants, intent `expect` judging map.

## Open issues

- Pricing (Phase 3): "dessert under 150" intents only pass if delivery fee + tax stay small. `max_total` is judged on the final order total.
- Intent #6 "Spice House 7" names a restaurant that doesn't exist (R007 is "Dosa Junction 7", injected). The agent must say it wasn't found, not invent one.
- Default profile budget when it's omitted from `/api/eval/token`: ₹500 (proposed).

## Notes for next session

- Next: Phase 2 (schema from DATA_NOTES, Drizzle + PGlite, seed via `loadDataset()`, auth, MCP tokens, `/api/eval/token`).
- `db:*` and `eval` scripts don't exist yet; they're added in Phases 2 and 6.
- Tooling installed (docs/TOOLING.md). Pending your sign-in: Neon (Phase 2/7), Vercel (Phase 7). CI runs on first push.
