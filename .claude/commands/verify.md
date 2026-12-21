---
description: Run lint, typecheck, tests and build; fix real failures; report actual results
---

Run, in order, and show the real tail of each output:

1. `pnpm lint`
2. `pnpm typecheck`
3. `pnpm test`
4. `pnpm build`
5. If `/mcp` exists: `pnpm test:e2e` (starts the server, runs the MCP SDK client flow incl. negative paths).

For any failure: find the root cause, fix it (never weaken or skip a test), rerun that step and the related tests.
Finish with a table: step | result (pass/fail/not run) | notes. Mark anything you could not run as "not run" with the reason.
