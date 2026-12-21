# Tooling prompt — let Claude Code add tools that make this project better

> Paste this into Claude Code once, after Phase 1 (when `package.json` exists). You can paste it again any time you feel a tool is missing.

---

You may install and configure tools, MCP servers, Claude Code plugins, CLIs and dev dependencies that make this project **faster to build, more correct, or better scored** (see .claude/project/BUILD_PROMPT.md and the grading checklist: MCP server 20, agent 20, guardrails 15, commerce 15, auth 10, evals 10, engineering 10, bonus +30). Use your judgement, but follow these rules.

## Step 1 — audit and propose

Look at the repo, `.claude/project/PROGRESS.md` and the phases still to do. Then give me a short table:

| Tool | Type (MCP server / plugin / CLI / dev dep) | What it improves for THIS project | Source (official URL / package) | Needs my account or credentials? | Install now? |

Only propose tools with a concrete payoff here. Every MCP server adds tool definitions to your context and slows every turn, so prefer **3–5 high-value tools** over many.

Candidates to evaluate (verify each one's current official install instructions first; don't install from memory):

- **Up-to-date library docs MCP** (e.g. Context7): current APIs for MCP SDK, AI SDK, Next.js and Drizzle. Prevents the most common class of bugs.
- **Browser automation MCP** (e.g. Microsoft's Playwright MCP): lets you open Genie, click through order flows, check the cart panel and streaming UI, and catch broken buttons. Also add `@playwright/test` for real e2e tests.
- **Neon MCP / Neon CLI**: create the DB and branches, run and inspect migrations (a dev branch, never prod data, for experiments).
- **Vercel MCP / Vercel CLI**: deploy, read build and runtime logs, set env vars.
- **GitHub CLI (`gh`)**: repo, issues, CI status.
- **MCP Inspector** (`npx @modelcontextprotocol/inspector`): no install needed, just use it.
- **Claude Code plugins** from the official marketplace (`/plugin`) that fit: code review, security review, testing. Only official or well-known publishers.
- Dev deps worth considering: `@playwright/test`, `msw` (mock the LLM API in agent unit tests, not in the product), `tsx`, `eslint-plugin-security`, `@upstash/ratelimit` or a simple Postgres rate limiter, `pino` (structured logs with redaction).
- CI: a GitHub Actions workflow running lint + typecheck + tests on every push (engineering points, and it proves the tests are real).

## Step 2 — install

- **Install without asking**: tools that need no account, come from an official publisher or a well-known package, and are read-only or local (docs MCP, Playwright MCP, Inspector, dev deps, the CI workflow file).
- **Ask me first**: anything that needs my login, API keys or OAuth (Neon, Vercel, GitHub, any LLM provider), anything that can change or delete cloud resources, any paid service, and anything from an unknown publisher. Tell me exactly what it will be able to do. I'll complete any sign-in myself; never ask me to paste secrets into chat.
- Add MCP servers at **project scope** (`claude mcp add --scope project ...` → `.mcp.json`) so they're versioned with the repo, unless one holds credentials; those go to local/user scope and never into git.
- Never commit secrets. Credentials live in `.env.local` / Vercel env vars, with placeholders in `.env.example`.
- Pin versions for dev deps. Don't add a runtime dependency if a few lines of our own code do the job.

## Step 3 — prove it helped

For each tool installed: run one real command or call that shows it works (output, not a claim), then record it in `docs/TOOLING.md` (what, why, how to use, scope) and in `CLAUDE.md` under a "Tools" heading in one line each, so future sessions use them. If a tool doesn't work after one retry, remove it and say so.

## Step 4 — use them

From now on:

- Check current library docs through the docs tool before writing code against MCP SDK / AI SDK / Next.js / Drizzle APIs.
- After any Genie UI change, use the browser tool to run the order flow and look at the result.
- After deploying, read the deployment logs and run `/mcp-smoke` against the live URL.

Finish with: the table of what was installed, what was skipped and why, and anything waiting on my approval.
