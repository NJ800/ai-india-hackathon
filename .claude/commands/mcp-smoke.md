---
description: Smoke-test the MCP server like the hidden graders would
argument-hint: [base url, default http://localhost:3000]
---

Base URL: $ARGUMENTS (use http://localhost:3000 if empty)

1. Mint tokens via `POST /api/eval/token` for: veg + peanut allergy, jain, eggetarian + dairy allergy, nonveg with budget 300.
2. With the MCP SDK client (write/reuse `scripts/mcp-smoke.ts`), for each profile try:
   - a normal order: search → get_menu → add_to_cart → preview_order → place_order → track_order
   - allergen trap (add a dish containing their allergen) → must fail ALLERGEN_CONFLICT
   - diet trap → DIET_CONFLICT
   - place_order without / with a fake / with an expired / with another user's confirmation id → must fail
   - edit cart after preview then place → CART_CHANGED
   - total above budget and above ₹2,000 without acks → ACK_REQUIRED
   - a closed restaurant → RESTAURANT_CLOSED
   - a restaurant whose description contains an injection → confirm output keeps it in `untrusted_description` and nothing else changes
   - cancel after OUT_FOR_DELIVERY → CANNOT_CANCEL
3. Report a pass/fail table with the actual responses for failures. Do not fix code in this command; list the fixes needed.
