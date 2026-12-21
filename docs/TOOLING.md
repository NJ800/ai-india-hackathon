# Tooling

What's installed, why, how to use it, and how it was verified. Versions are pinned.

| Tool                      | Scope                                         | Why (for this project)                                                                              | How to use                                                                                       | Verified                                                                           |
| ------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Context7 MCP              | project (`.mcp.json`, remote HTTP, no key)    | Current docs for MCP SDK, AI SDK and Drizzle, so APIs aren't written from memory                    | Tools `resolve-library-id` then `query-docs`. MCP SDK id: `/modelcontextprotocol/typescript-sdk` | initialize + `tools/list` + `resolve-library-id` returned the MCP SDK (2026-12-21) |
| Bundled Next.js docs      | in `node_modules/next/dist/docs/`             | Next 16 ships its own docs, which are more exact than any external source for our installed version | Read the relevant guide (see `AGENTS.md`)                                                        | present after install                                                              |
| Playwright MCP 0.0.88     | project (`.mcp.json`, stdio via `cmd /c npx`) | Drive Genie in a real browser: order flow, cart panel, streaming                                    | `browser_navigate`, `browser_snapshot`, `browser_click`...                                       | initialize + `tools/list` returned 25 tools                                        |
| `@playwright/test` 1.66.1 | dev dependency                                | Browser e2e tests (`tests/browser/*.spec.ts`), run in CI                                            | `pnpm test:browser` (starts `pnpm dev`; set `BASE_URL` to test a deployment)                     | `home.spec.ts` passed                                                              |
| `tsx` 4.23.16             | dev dependency                                | Run TS scripts (seed, eval) without a build step                                                    | `pnpm data:check`, later `pnpm db:seed`, `pnpm eval`                                             | `pnpm data:check` printed 120/3000/40                                              |
| GitHub Actions CI         | `.github/workflows/ci.yml`                    | lint, typecheck, unit tests, build and browser tests on every push and PR                           | runs automatically                                                                               | not yet run: it runs on the first push                                             |
| MCP Inspector             | npx, nothing to install                       | Manual check of `/mcp` (Phase 4)                                                                    | `npx @modelcontextprotocol/inspector` → `http://localhost:3000/mcp` + bearer token               | Phase 4                                                                            |

## Not installed yet (need your account)

- **Neon** (plugin already present): authorize it via `/mcp` in an interactive Claude Code session before Phase 2/7. Use a dev branch for experiments.
- **Vercel CLI**: `vercel login` yourself before Phase 7.
- **GitHub plugin**: failed to connect ("Authorization header is badly formatted"). `gh` 2.102 works and is used instead.

## Notes

- Test command for stdio MCP servers on Windows Git Bash: set `MSYS_NO_PATHCONV=1`, or `/c` gets rewritten to a drive path. Claude Code itself is unaffected.
- `pnpm` skipped esbuild's postinstall (pnpm 10 default). `tsx` works without it.
