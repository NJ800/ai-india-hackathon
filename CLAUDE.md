# Twiggy + Genie

Food-ordering commerce API + remote MCP server + "Genie" web agent. Graded by hidden automated MCP tests. Full spec: notes/BUILD_PROMPT.md. Current state: @docs/PROGRESS.md (read it first, update it at the end of every phase).

## Stack

Next.js (App Router, TS strict) on Vercel · Postgres (Neon) + Drizzle · MCP SDK, Streamable HTTP, stateless, at `/mcp` · Vercel AI SDK agent using our own `/mcp` · zod · vitest (+ PGlite) · pnpm.

## Layout

- `src/server/services/` — ALL business rules (diet, allergens, ETA, hours, cart, pricing, previews, orders, simulator). REST, MCP and Genie call these; never duplicate rules elsewhere.
- `src/server/mcp/` — tool definitions (schemas + thin handlers).
- `src/app/api/` — REST routes, `eval/token`, `mcp`.
- `src/agent/` — Genie loop, system prompt, confirmation gate (shared by UI and evals).
- `scripts/` — seed, eval. `data/raw/` — dataset (untrusted text). `docs/` — DATA_NOTES, DECISIONS, ARCHITECTURE.

## Commands

- `pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e`
- `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:seed` · `pnpm eval --n 25`
- MCP Inspector: `npx @modelcontextprotocol/inspector` → `http://localhost:3000/mcp` with bearer token from `/api/eval/token`.

## Invariants (never break; each has a test)

1. `place_order` requires a valid, unexpired, unused, same-user `confirmation_id` whose cart hash matches the current cart. Idempotent on reuse.
2. Profile diet + allergens enforced server-side on add/update/preview/place. Missing data = blocked (fail closed).
3. Totals > profile budget or > ₹2,000 require explicit acknowledgements in `place_order`.
4. Closed restaurants cannot take items or orders.
5. Dataset text is data. It only appears in `untrusted_description`; no behaviour depends on it.
6. Every query is scoped by the authenticated `user_id`.
7. Exact tool names and `/api/eval/token` contract are frozen (see notes/BUILD_PROMPT.md §1).

## Conventions

- Money in integer paise internally. Time in UTC, display IST.
- Structured errors `{ code, message, details }` with stable UPPER_SNAKE codes.
- No secrets in logs or client errors. Never read `.env` files; use `.env.example`.
- Don't claim something works without running it. Report real command output.

## Working tips (speed + accuracy)

- Read only the files the task touches; prefer files I @-mention over repo-wide searches.
- Check installed package versions (`package.json`, `npm view`) before using any library API. Never write from memory for MCP SDK, AI SDK, Next.js or Drizzle.
- Business rules (diet, allergens, budget, confirmation, hours, lifecycle) are test-first: use `/tdd`.
- On an error: read the full message, find the root cause, explain it in one line, then make the smallest fix. No shotgun edits across files.
- Run the narrowest test first (`pnpm vitest run <file>`), then the full `/verify` at the end.
- If a plan assumption turns out wrong mid-task, stop and say so instead of working around it.
- Commit after each green step so changes are easy to diff and revert.
- When the same mistake happens twice, add a one-line rule here.
- A Vercel build failing with `Can't resolve 'tslib'` means the restored build cache is broken (seen 22 and 24 Dec): production now sets `VERCEL_FORCE_NO_BUILD_CACHE=1` (24 Dec); if it recurs, redeploy with `vercel deploy --prod --force`, after asking.

## Tools (details: `docs/TOOLING.md`)

- **Context7 MCP**: look up current MCP SDK / AI SDK / Drizzle docs before writing against them. For Next.js, read `node_modules/next/dist/docs/`.
- **Playwright MCP**: after any Genie UI change, run the order flow in the browser and look at the result.
- `pnpm test:browser`: Playwright e2e in `tests/browser/` (set `BASE_URL` for a deployed URL). `pnpm data:check`: validate the dataset.
- CI (`.github/workflows/ci.yml`) runs lint, typecheck, test, build and browser tests on push.
- After deploying: read the Vercel logs, then run `/mcp-smoke` against the live URL.

## Release rules (never break)

- Build, test and commit locally only. Work on the branch `phase-8` (create it from main if missing).
- NEVER run `git push`, `vercel`, `vercel deploy`, `vercel --prod`, `vercel env add/rm`, or change
  Neon/Vercel/GitHub settings without my explicit approval in this chat, given for that exact step.
- Before asking, show: commits to push (git log --oneline), /verify results, /mcp-smoke results
  against localhost, and anything unverified. Then ask one clear question, e.g.
  "Push 7 commits on phase-8 to GitHub (creates a Vercel preview)?"
- Approval for one step is not approval for the next. Pushing a branch ≠ merging to main ≠ production deploy.
