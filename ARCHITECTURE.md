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
    R["REST /api/*<br/>cart, orders, groups,<br/>payments, me"]
    S["services/<br/>diet · allergens · hours · ETA<br/>cart · pricing · previews · orders · simulator"]
  end
  L[(LLM chain<br/>Gemini key 1 → 2 → 3 → Groq)]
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
7. **Live tracking in the browser.** `GET /api/orders/:id/events` is a Server-Sent Events stream (`src/server/order-events.ts`). It re-reads the order every 2 s and sends it only when the status changes, sends a heartbeat every 15 s, and closes after 50 s; `EventSource` reconnects by itself. Without `EventSource`, or when the stream is refused, `useOrder` polls every 3 s.

**Genie** does the same steps, as an MCP client of our own `/mcp`. Each chat turn:

- issues a 10-minute token for the logged-in user, and deletes it when the turn ends;
- wraps `place_order` in a code gate (`src/agent/gate.ts`): the preview must have been shown in an earlier turn, the user's next message must be a clear yes, and acknowledgements need a second yes that answers the gate's warning;
- runs the LLM for at most 10 steps. The last step has no tools, so the turn always ends with a reply.

## Genie in more detail

The model chooses tool calls; code around the tools keeps it honest. Each layer is a thin wrapper over the MCP tools, so the server rules still apply underneath:

| Layer               | File                                                  | What it does                                                                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Understanding       | `src/agent/understand.ts`, `src/lib/language-pack.ts` | Parses English, Hinglish and typos (quantity, price and time caps, references like "upar wala"). Shown to the model as an "Understood (from code)" note.                                                                        |
| Conversation limits | `src/agent/limits.ts`                                 | Keeps the user's own price, time and quantity in code. A preview over a stated price or time cap returns `LIMIT_EXCEEDED`; one with fewer portions than stated returns `QUANTITY_MISMATCH`. The model must fix the cart or ask. |
| Alias search        | `src/lib/dish-match.ts`                               | Dish names match exact > alias ("chowmein" → Hakka Noodles) > typo, and report `matched_alias`.                                                                                                                                 |
| Conversation        | `src/agent/conversation.ts`, `context.ts`             | Holds the cart while the user is asking or unclear; tone and reference handling.                                                                                                                                                |
| Turn guard          | `src/agent/turn-guard.ts`                             | Stops loops (repeated searches) and turns tools off so the model must answer.                                                                                                                                                   |
| Confirmation gate   | `src/agent/gate.ts`                                   | `place_order` only after a preview shown in an earlier turn and a clear yes; a second yes for acknowledgements.                                                                                                                 |
| Reply guard         | `src/agent/turn-guard.ts`                             | The last check on what the user reads: a reply can't say "placed" unless `place_order` succeeded, and the second-yes warning is written in code.                                                                                |

**Model fallback** (`src/agent/fallback.ts`, `model.ts`). The model is a chain: Gemini on key 1, the same model on keys 2 and 3 (other Google projects, each with its own quota), then Groq `openai/gpt-oss-120b`. A call moves to the next link only on HTTP 429, 5xx or no connection, before any output. Bad requests and bad keys fail as they are. A rate-limited link is skipped for 60 s. Logs name the link and status, never keys. Groq's free plan (8K tokens per minute) is too small for a Genie turn, so it is only a last try.

## Group orders and online payment

- **Group orders** (`src/server/services/groups.ts`). The owner creates a group for one restaurant and shares a link `<group id>.<HMAC>` (never stored, checked in constant time, valid 2 h, at most 12 people). Guests add their own items. Every item must suit the guest who adds it and the owner, because the owner places the order through their own cart and the normal preview → confirm → place flow.
- **Online payment** (`src/server/services/payments.ts`, Razorpay **test mode**, web checkout only). Every `place_order` check runs before a Razorpay order is created, for exactly the previewed total. After payment, the signature is checked against our stored Razorpay order id and the amount is re-fetched; then the order is placed with the same checks. If placing fails after the money moved, the payment is refunded in full, once. The webhook covers a closed browser. MCP `place_order` is always cash on delivery.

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

## Routes

| Path                                                                              | What                                                           |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `/mcp`                                                                            | Remote MCP server (Streamable HTTP, stateless, bearer token)   |
| `POST /api/eval/token`                                                            | Frozen contract: profile in, `{ "token" }` out                 |
| `/api/auth/{signup,login,logout,demo}`, `/api/me`, `/api/tokens`                  | Accounts, profile, personal MCP tokens                         |
| `/api/restaurants`, `/api/restaurants/:id/menu`, `/api/suggestions`               | Catalog search, menus, time-of-day suggestions                 |
| `/api/cart`                                                                       | View, add, change, clear                                       |
| `/api/orders/preview`, `/api/orders`, `/api/orders/:id`, `/api/orders/:id/cancel` | Preview, place, latest, track, cancel                          |
| `/api/orders/:id/events`                                                          | Live tracking (Server-Sent Events)                             |
| `/api/orders/{history,usual,reorder}`                                             | History, "your usual", reorder into the cart                   |
| `/api/groups/*`                                                                   | Group orders (create, join, items, menu, lock, preview, place) |
| `/api/payments/{config,start,verify,webhook}`                                     | Razorpay test mode                                             |
| `/api/chat`                                                                       | Genie turn (session cookie)                                    |
| `/api/cron/cleanup`                                                               | Daily: deletes eval users older than 7 days                    |

**UI (design v3).** Client components call the REST routes; no rule lives in the browser. The Genie confirm card is drawn from the `preview_order` result, and its buttons only send words ("yes"), so the same gate decides. Tracking minutes and the live order bar come from the order's own times. Tokens and patterns: `docs/DESIGN_SYSTEM.md`.

Pages: `/` restaurants, `/restaurants/:id` menu, `/cart`, `/orders`, `/orders/:id`, `/genie`, `/group/:token`, `/login`, `/evals`, `/credits`, `/offline`.

## Data model

```mermaid
erDiagram
  users ||--o{ mcp_tokens : "has"
  users ||--o| carts : "has one"
  carts ||--o{ cart_items : "holds"
  users ||--o{ order_previews : "previews"
  order_previews ||--o| orders : "placed once (preview_id UNIQUE)"
  users ||--o{ orders : "places"
  orders ||--o{ order_items : "snapshot"
  order_previews ||--o| payments : "paid for"
  payments ||--o| orders : "settles"
  users ||--o{ group_orders : "owns"
  group_orders ||--o{ group_members : "joined by"
  group_members ||--o{ group_items : "adds"
  restaurants ||--o{ dishes : "serves"
  dishes ||--o{ cart_items : ""
  dishes ||--o{ order_items : ""
  dishes ||--o{ group_items : ""
```

`payment_events` stores processed webhook event ids, so a repeated webhook does nothing. Money is integer paise; times are UTC and shown in IST.

## Code map

- `src/server/services/`: every business rule, each with its tests.
- `src/server/mcp/`: tool schemas and thin handlers. Errors are `isError` with `{code, message, details}`.
- `src/app/`: REST routes, `/mcp`, `/api/chat`, `/api/eval/token`, `/api/cron/cleanup`, and the UI pages.
- `src/agent/`: Genie's prompt, understanding, limits, confirmation gate, yes matcher, model fallback and loop. Shared by the chat route and `pnpm eval`.
- `src/server/order-events.ts`: the live tracking stream.
- `src/evals/`, `scripts/eval.ts`: headless eval runs, judged from final MCP state.
- `scripts/`: migrate, seed, demo account, MCP e2e, live smoke test, hidden-test simulation, contract check, evals.

## Trade-offs

| Choice                                                             | Why                                                                                  | What it costs                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| One Next.js app for API, MCP and UI                                | One service layer, one deploy, no duplicate rules                                    | The three can't scale separately                                             |
| Stateless `/mcp` (a new server per request)                        | Fits serverless; any instance can answer                                             | No server-pushed MCP messages; one token lookup per request                  |
| Order status computed when read                                    | No worker or queue; can't drift                                                      | Only a simulator can work this way; a real kitchen would push events         |
| Genie calls our own `/mcp` over HTTP                               | Same powers and limits as any outside client; every chat exercises the MCP server    | One extra network hop per tool call                                          |
| Rules in code around the model                                     | Works with any model, testable without one                                           | More code than a longer prompt; strict yes matching sometimes asks once more |
| Replies are held back right after a "yes"                          | A false "order placed" can be replaced before it is shown                            | Those short replies appear at once instead of streaming                      |
| Rate limits and model cooldown in memory                           | No extra service                                                                     | Limits are per instance, not global                                          |
| Dataset `is_open` decides; hours are opt-in (`ENFORCE_OPEN_HOURS`) | Graders can order at any hour                                                        | Listed hours are shown but not enforced by default                           |
| Delivery point is the city centre or coordinates                   | The dataset has no addresses, and there is nothing for an injected address to change | No street address                                                            |

**Next:** a shared store for rate limits, street addresses, and shorter Genie replies.

## Secrets and configuration

- Production secrets live only in Vercel env vars: `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, the LLM keys (`GOOGLE_GENERATIVE_AI_API_KEY`, `_2`, `_3`, `GROQ_API_KEY`) and the Razorpay test keys. `.env*` files are git- and Vercel-ignored; `.env.example` lists every name.
- Logs carry error names, status codes and driver error codes, plus the names (never values) of env vars that fail validation. Never request bodies, tokens or keys.
- `src/env.ts` validates the environment with zod on first use:
  - production requires `AUTH_SECRET`;
  - `APP_URL` must be https;
  - the scripted test model is refused.
