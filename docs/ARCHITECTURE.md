# Architecture

One Next.js app on Vercel (`sin1`) with one Postgres database on Neon (Singapore). It contains three things:

- the commerce API;
- the remote MCP server at `/mcp`;
- Genie, a chat agent that is itself an MCP client of `/mcp`.

All ordering rules live in one place, `src/server/services/`. Every caller goes through it.

```mermaid
flowchart LR
  subgraph Untrusted callers
    G[Graders / Claude / Cursor<br/>MCP clients]
    B[Browser<br/>Genie UI]
  end
  subgraph Vercel: Next.js
    T["/api/eval/token<br/>mint user + token"]
    M["/mcp<br/>Streamable HTTP, stateless<br/>bearer auth"]
    C["/api/chat<br/>session cookie"]
    A["Genie agent<br/>src/agent: prompt, gate, loop"]
    R["REST /api/*<br/>cart, orders, me"]
    S["services/<br/>diet · allergens · hours · ETA<br/>cart · pricing · previews · orders · simulator"]
  end
  L[(LLM<br/>Gemini)]
  D[(Neon Postgres)]

  G -->|POST profile| T
  G -->|Bearer token| M
  B -->|cookie| C --> A
  A -->|per-turn token, Bearer| M
  A <-->|messages, tool calls| L
  B -->|cookie| R
  M --> S
  R --> S
  T --> S
  S --> D
```

## Request flow: one order

1. **Token.** An external client calls `POST /api/eval/token` with a profile. A fresh user is created, and the client gets a random token. Only its SHA-256 hash is stored.
2. **Tools.** Each `/mcp` request creates a stateless MCP server (`src/app/mcp/route.ts`) and resolves the bearer token to a `user_id`. Every service call is scoped to that `user_id`.
3. **Cart.** `search_restaurants` → `get_menu` → `add_to_cart`. The cart services reject anything the profile forbids, from a closed restaurant, or from a second restaurant. The cart row is locked (`SELECT … FOR UPDATE`) during edits.
4. **Preview.** `preview_order` re-validates the cart, computes the total (subtotal + ₹20 delivery + 5% GST) and the ETA, then stores an `order_previews` row. The row has a 128-bit random id, a hash of the cart, the total, the required acknowledgements and a 5-minute expiry.
5. **Place.** `place_order(confirmation_id, acknowledgements)` runs in one transaction. It checks, in turn:
   - the preview belongs to this user and hasn't expired;
   - the cart hash still matches;
   - every required acknowledgement was passed;
   - the restaurant is open;
   - every item passes diet and allergens again.

   Then `UPDATE … SET used_at = now() WHERE used_at IS NULL` claims the preview, and the order is inserted (`orders.preview_id` is UNIQUE). Retrying with the same id returns the same order. Five parallel calls on Neon produced exactly one order (`mcp.e2e.test.ts`).

6. **Track.** The order status is computed from `placed_at` and a stored stage schedule when it's read: PLACED → ACCEPTED (+20 s) → PREPARING (+60 s) → OUT_FOR_DELIVERY (after prep) → DELIVERED (at ETA). There's no background worker, which suits serverless. Cancelling is allowed only in PLACED or ACCEPTED.

**Genie** does the same steps, as an MCP client of our own `/mcp`. Each chat turn:

- issues a 10-minute token for the logged-in user, and deletes it when the turn ends;
- wraps `place_order` in a code gate (`src/agent/gate.ts`): the preview must have been shown in an earlier turn, the user's next message must be a clear yes, and acknowledgements need a second yes that answers the gate's warning;
- runs the LLM for at most 10 steps. The last step has no tools, so the turn always ends with a reply.

## Trust boundaries

| Boundary                          | What crosses it                                | Treated as                                                          | Enforced by                                                                                                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP client → `/mcp`               | tool calls and arguments                       | **untrusted**: any client, any order of calls, possibly adversarial | bearer token → `user_id`; zod input validation; all rules in `services/`                                                                                                                                                                                       |
| Browser → `/api/chat`, REST       | messages, cart edits                           | **untrusted**: forged history, `system` roles, file parts           | session cookie (HS256, httpOnly); body limits; only user text parts accepted; CSRF content-type check                                                                                                                                                          |
| LLM → tools                       | tool calls Genie's model chooses               | **untrusted**: can be persuaded or skip steps                       | the same server rules, plus the `place_order` gate in code                                                                                                                                                                                                     |
| Dataset → output                  | restaurant descriptions (8 contain injections) | **data**: never instructions                                        | sanitized, length-capped, returned only as `untrusted_description` with a `contains_instruction_like_text` flag; no logic reads it                                                                                                                             |
| Server → Neon                     | SQL                                            | trusted                                                             | Drizzle with parameters only. Every query on user data (profile, tokens, cart, previews, orders) filters by the authenticated `user_id`; the catalog is public. The one cross-user statement is the cron cleanup, limited to `is_eval` users older than 7 days |
| Vercel Cron → `/api/cron/cleanup` | daily trigger                                  | authenticated                                                       | `Bearer $CRON_SECRET`, compared in constant time; refuses all calls if unset                                                                                                                                                                                   |

The rule of thumb: an LLM, or any external client, can always decide to call `place_order`. So everything that makes an order safe is checked by the server, at the moment of placing:

- diet and allergens;
- opening;
- budget and ₹2,000 acknowledgements;
- the preview the user saw, and that it's still the current cart.

The Genie gate adds a second, conversational check on top for our own agent. It never replaces the server checks.

## Code map

- `src/server/services/`: every business rule, each with its tests.
- `src/server/mcp/`: tool schemas and thin handlers. Errors are `isError` with `{code, message, details}`.
- `src/app/`: REST routes, `/mcp`, `/api/chat`, `/api/eval/token`, `/api/cron/cleanup`, and the UI pages.
- `src/agent/`: Genie's prompt, confirmation gate, yes matcher and model loop. Shared by the chat route and `pnpm eval`.
- `src/evals/`, `scripts/eval.ts`: headless eval runs, judged from final MCP state.
- `scripts/`: migrate, seed, MCP e2e, live smoke test, evals.

## Secrets and configuration

- Production secrets live only in Vercel env vars: `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET` and the LLM key. `.env*` files are git- and Vercel-ignored.
- Logs carry error names, status codes and driver error codes, plus the names (never values) of env vars that fail validation. Never request bodies, tokens or keys.
- `src/env.ts` validates the environment with zod on first use:
  - production requires `AUTH_SECRET`;
  - `APP_URL` must be https;
  - the scripted test model is refused.
