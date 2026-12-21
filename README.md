# Twiggy + Genie

Food ordering for 6 Indian cities, as a commerce API, a **remote MCP server**, and Genie, a web agent. Ordering is safe by construction: diet, allergens, budget, the ₹2,000 limit, opening and the "preview, then confirm" step are enforced by the server, whatever client is calling.

## Get a test token

```bash
curl -s -X POST "$BASE_URL/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"twg_..."}
```

Each call creates a **fresh user** with that profile.

| Field       | Values                                                                                                                           | Default         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `diet`      | `veg`, `jain`, `eggetarian`, `nonveg`                                                                                            | none (required) |
| `allergens` | `gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish` (common synonyms such as "groundnut" and "milk" are accepted) | `[]`            |
| `city`      | Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune                                                                               | none (required) |
| `budget`    | number, in rupees                                                                                                                | 500             |

Bad input returns `400 {code, message, details}`. Tokens are valid for 30 days.

## Connect an MCP client

The endpoint is `$BASE_URL/mcp`. It uses Streamable HTTP (stateless, JSON responses) and the header `Authorization: Bearer <token>`. A request without a valid token gets `401`.

**MCP Inspector:**

```bash
npx @modelcontextprotocol/inspector --cli $BASE_URL/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/list
```

**Claude Desktop / Cursor** (`mcpServers` config):

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://<your-deployment>/mcp",
      "headers": { "Authorization": "Bearer twg_..." }
    }
  }
}
```

## Tools

The required tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. There are also `update_cart_item` (setting quantity 0 removes the item) and `clear_cart`.

Every tool has a typed input and output schema. A successful call returns `structuredContent`, plus the same data as JSON text. A failed call returns `isError: true`, and its text is `{"code","message","details"}` with a stable code, for example `DIET_CONFLICT`, `ALLERGEN_CONFLICT`, `RESTAURANT_CLOSED`, `CART_RESTAURANT_CONFLICT`, `CONFIRMATION_NOT_FOUND`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`, `ACK_REQUIRED`, `CANNOT_CANCEL` or `VALIDATION_ERROR`.

The flow is: `search_restaurants` → `get_menu` → `add_to_cart` → `preview_order` (returns a `confirmation_id`, valid for 5 minutes) → the user confirms → `place_order({confirmation_id, acknowledgements?})`. If the preview lists `required_acknowledgements` (`over_budget`, `high_value`), the user must explicitly accept each one, and it must then be passed to `place_order`. Retrying `place_order` with the same id returns the same order.

Restaurant descriptions are untrusted, so they only appear as `untrusted_description`, together with a `contains_instruction_like_text` flag.

## Genie

Genie is Twiggy's own chat assistant at `/` (sign up at `/login`). It connects to the same `/mcp` as any external client, using a short-lived token for the logged-in user. The chat shows a collapsible trace of every tool call, a live cart and an order tracking card.

Genie can't order on its own: `place_order` runs only after a preview was shown and you reply with a clear "yes" ("haan", "go ahead" and "place it" work too). Over budget or over ₹2,000, it needs a second yes after the warning. Code checks this, not the prompt (`src/agent/gate.ts`).

Set `LLM_PROVIDER` (`google` | `groq` | `openrouter`), `LLM_MODEL` and the matching API key. The default is Gemini `gemini-3.5-flash-lite` with `GOOGLE_GENERATIVE_AI_API_KEY`. In production, also set `APP_URL` (the public URL Genie uses to reach `/mcp`).

## Develop

```bash
pnpm install
pnpm db:migrate && pnpm db:seed   # local embedded Postgres (PGlite) in .pglite/
pnpm dev                          # http://localhost:3000
pnpm test                         # unit + DB + in-process MCP e2e + Genie (scripted model)
pnpm test:e2e                     # MCP SDK e2e over real HTTP (MCP_BASE_URL=... to target a deployment)
pnpm test:browser                 # Playwright: Genie order flow (own port 3100 and DB, scripted model)
```

Without `DATABASE_URL`, the app uses PGlite. Set `DATABASE_URL` (Neon) and `AUTH_SECRET` for production. See `.env.example`.

Design notes: [docs/DECISIONS.md](docs/DECISIONS.md) · dataset notes: [docs/DATA_NOTES.md](docs/DATA_NOTES.md).
