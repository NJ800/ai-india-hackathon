# Genie language pack: understand every way people ask for food, and fix the latest chat bugs

> Copy `data/language/genie-language-pack.json` and `data/language/genie-utterances.jsonl` into the repo first. Then `/clear`, strongest model, paste below. Do this **after** the frontend redesign is committed (or on its branch). Local only, don't push.

---

## Why a data file, not training

We don't fine-tune the LLM. It would be slow and expensive, hard to verify, and impossible to explain line by line in the walkthrough. Instead:
1. **Deterministic understanding** from a reviewed data file: dish aliases, Hinglish verbs, typos, numbers, moods and filters.
2. **Server-side alias search,** so external MCP clients (Claude, ChatGPT) also find "chowmein".
3. **A labelled test corpus** that measures understanding in CI.

The LLM still writes the replies. The code gives it correct facts and enforces the limits.

## 0. Reproduce the latest failures first (scripted model + live model if quota allows)

Conversation from testing (veg profile, dairy-free request):
1. Genie offered dairy-free options "under ₹200 (final price under your ₹500 budget)", then wrote "within your ₹171 limit" on every line.
   - ❌ Leaked internal math: ₹171 is the item-price cap prompt.ts computes from "under ₹200".
   - ❌ Three different numbers confused the user.
2. User: `yes` to "Would you like to try a different vegetarian dish … or explore other options?"
   - ❌ A bare yes to an either/or question was treated as a choice.
3. User: `ek kaaam karo chowmein khia do` (typos of "kaam" and "khila").
   - ✅ Hinglish reply and the right dish.
   - ❌ It jumped straight to a preview (6 steps) at **₹305.60**, above the user's earlier "under ₹200", without saying so.
   - ❌ It didn't say whether the dish is dairy-free.

Explain the root cause of each before changing code. These are mostly not vocabulary problems: limits live only in the prompt, and internal numbers reach the user.

## 1. Load and validate the language pack

- Add `src/agent/language-pack.ts`, which loads `data/language/genie-language-pack.json` through a strict zod schema at build/test time. Bundle it; no runtime file reads on Vercel.
- **Test:** every key in `dishes` matches a real base dish name in `data/raw/dishes.json` (name without "(Large)" etc.). Every key in `cuisines` matches a real cuisine. Every `moods.*.suggest` entry is a real dish. No alias maps to two dishes.
- **Merge, don't duplicate:** `lexicon.ts`, `context.ts`, `language.ts`, `affirm.ts`, `payment-choice.ts` and `request-allergens.ts` already exist. Move their word lists into, or reconcile them with, the pack so there is one source of words. Keep their behaviour and tests.

## 2. Normaliser and parser (`src/agent/understand.ts`)

Implement the pack's `matching_rules` exactly:
- **Normalising:**
  - lowercase, strip punctuation (keep ₹ and digits)
  - collapse repeated letters (try both the 2-letter and 1-letter forms)
  - treat v/w and ph/f as the same
  - remove fillers
- **Matching:**
  - Longest phrase first.
  - Fuzzy (Damerau-Levenshtein ≤1 for 4–6 letters, ≤2 for 7+), only against the pack's vocabulary, never for words of 3 letters or fewer.
  - Allergen fuzzy matches may only add restrictions.
  - Hindi number words count as quantities only next to a marker or directly before a dish ("do plate chowmein" = 2; "chowmein khila do" = no quantity). "dal do" is a verb.
- **Output** a typed `Understanding`:
  - `{ intent, dishes[], dishesAny[], variant?, quantity?, quantityDelta?, priceCap?, maxEta?, spice?, mood?, allergensAdded[], dietStricter?, pick?, ambiguous?, partySize?, language }`
  - Plus a confidence score and the matched spans.
- Feed it to the model as a short system note each turn: "Understood: order_now · dish Veg Hakka Noodles · no quantity given · price cap ₹200 (from earlier) · allergens added: dairy". Code-enforced parts (allergens, conversation limits) don't depend on the model reading it.
- **Ambiguity** (`ambiguous_dish_words`, `ambiguous_intents`, a yes to an either/or question): the note tells the model to ask one short question naming the options. Detect "either/or" from the previous Genie message (" or ", " ya ", two options offered).

## 3. Conversation limits in code (the ₹305.60 bug)

- Keep **conversation state** derived from user messages: the price cap, max ETA, spice direction, added allergens and stricter diet. It lasts until the user changes it ("budget badha do", "₹400 tak chalega", "koi limit nahi").
- Before `add_to_cart` / `preview_order` in Genie, the agent wrapper checks the state:
  - If a dish or total breaks the user's own stated cap or ETA, don't preview silently. Tell the model to say so and ask, in the user's language: "Chowmein ₹305.60 ka padega, aapne ₹200 bola tha. Chalega, ya ₹200 ke andar kuch aur dikhaun?"
  - This works like a soft gate: the user can say yes. Profile rules (diet, allergens, ₹2,000, profile budget) stay hard and server-enforced, as today.
- **Never show internal numbers.** Search with the computed item cap, but always talk in the user's own terms: "under your ₹200". Remove every "₹171 limit"-style phrase. Add an eval check that no reply contains a rupee figure that didn't come from the user, a dish price or a total. Show the profile budget only when it's the binding limit or exceeded.
- **New dish request mid-conversation:** with exactly one good match inside the limits, act, and mention the active restrictions it meets ("dairy-free ✓, under ₹200 ✓"). With several matches, or any limit broken, show up to 3 options or ask. Never 6 tool steps for a single dish when one search would do; log tool counts in evals.

## 4. Server-side alias search (helps every MCP client)

- In `catalog.ts` search (and `get_menu` filtering if it takes text), expand `dish_query` and `query` with the pack's aliases and fuzzy rules before matching dish and cuisine names. So "chowmein", "golgappe", "kekda" and "hydrabadi biryani" work for Claude Desktop and the hidden tests too.
- Pure function, unit-tested. Results ranked exact name > alias > fuzzy. Return `matched_alias` in results so clients can say "Chowmein = Veg Hakka Noodles here".
- The MCP input schema and tool names are unchanged. Update the tool descriptions to mention that common names and Hinglish are understood.

## 5. Tests and evals

- **`genie-utterances.jsonl` (60 labelled lines) becomes a test:** `understand()` must produce each `expect` field. Report accuracy; target 100% on this set. Add any new phrases you find to both files; never loosen expectations to pass.
- Add 15 more lines from real failures in `evals/` logs, if any.
- Scripted browser test reproducing §0. It must now:
  - offer options in the user's terms (no ₹171)
  - ask "which one?" after a bare yes to an either/or
  - for "ek kaaam karo chowmein khia do", say it's ₹305.60 against their ₹200 and ask before previewing
- Eval run (`pnpm eval --n 25` plus the Hinglish intents) with a new column, "understood correctly" (from the corpus), next to success and violations.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm test:browser && pnpm test:e2e`, then `/mcp-smoke` (plus a new smoke check: `search_restaurants {dish_query:"chowmein"}` returns Veg Hakka Noodles).

## 6. Report

Show:
- the root causes from §0
- the before/after transcript of the §0 conversation
- corpus accuracy
- the eval table

Add a "Language pack" section to `docs/DECISIONS.md` (why a data file and deterministic parsing instead of fine-tuning; how to add words). Commit locally: `feat(genie): language pack, typo-tolerant understanding, conversation limits in code, alias search`. Then stop.
