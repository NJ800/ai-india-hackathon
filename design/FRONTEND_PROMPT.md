# Twiggy frontend redesign — final build prompt

> **Before pasting:**
> 1. Copy the research folder into the repo so these exist: `design/BRIEF.md`, `design/preview.html`, `design/inspiration/…`
> 2. Save this file as `.claude/project/FRONTEND_PROMPT.md` and the updated `PHASE8_PROMPT.md` beside it.
> 3. Fresh Claude Code session (`/clear`), strongest model, then paste everything below the line.
>
> Order of work: **this prompt first**, then PHASE8 Part B (bonus features), which builds every bonus UI with the specs in §7 below.

---

Restyle Twiggy to the approved design in `design/BRIEF.md` and get the UI ready for the Phase 8 bonus features.

- `design/BRIEF.md` is the **source of truth** for colours, type, spacing, components, wording and motion.
- `design/preview.html` is the **working visual reference**. Open it, run it, and match its look and behaviour. Its CSS and markup were written for this project and can be adapted into our components.
- `design/inspiration/` holds private screenshots of other companies' sites. The repo is public, so **first add `design/inspiration/` to `.gitignore`** (use `git rm -r --cached` if anything was already staged). Never copy, import or publish those images. Borrow patterns only.

Phases 1–7 are done and live at https://twiggy-genie-silk.vercel.app. Don't break anything that works.

## 0. Ground rules

- **UI only.** No changes to MCP tools, services, guardrails, `src/agent/gate.ts`, `src/agent/affirm.ts`, API contracts or the order lifecycle. The one exception is the bug in Step 1.1, which gets a test. `/mcp-smoke` must still pass at the end.
- **Local only.** Create branch `frontend-design` from `main`. Commit locally after each step and never push or deploy. Follow the release rules in CLAUDE.md.
- **CSS only for motion** (Tailwind 4 + `tw-animate-css` are already installed). No new animation library. Use the timings in BRIEF §6. Fix the global reduced-motion rule (BRIEF §6: add `animation-iteration-count: 1 !important`).
- **No fake UI.** Nothing that does nothing: no mic, payment or share buttons until their feature is really built (§7). No dish photos inside Genie.
- **Labels come from our own data.** Tool names, DB fields and server results only. Restaurant or dish description text is never shown as a label or instruction.
- **Keep the tests.** Keep every `data-testid` (`tool-call`, `ack-notice`, `order-card`, `order-status`, `cart-panel`, `cart-total`, `messages`, `msg-*` …) plus `data-tool` / `data-status` on trace rows. `tests/browser/{genie,shop,smoke}.spec.ts` (scripted model) must stay green. If an assertion has to change because the UI changed on purpose, update it and say so. Never delete coverage.
- **After every step:**
  1. Run `pnpm lint && pnpm typecheck && pnpm test && pnpm test:browser`.
  2. Take screenshots at 1440px and 390px, light and dark, with the scripted model, and compare them with `design/preview.html`.
  3. Fix any differences, commit, and report briefly with the screenshots.

## 1. Decisions (the brief's recommendations; use these unless I say otherwise)

1. **Brinjal** `#6A2450` replaces the burnt orange as primary. **Peacock** `#17597A` is the `live` colour. Brinjal means "you act", peacock means "Genie is working".
2. **Anek Latin** (650) replaces Newsreader for headings. **Geist** stays for body text. In `src/app/layout.tsx` load both with `subsets: ["latin", "latin-ext"]` so the ₹ glyph is preloaded. Keep `.num` (tabular figures) on every price, time and count.
3. **The growing twig** is the thinking indicator.

## 2. Step 1: Genie chat (`src/components/genie/genie-app.tsx`, `tool-trace.tsx`)

1. **Blank-gap bug.** The indicator renders only while `status === "submitted"` (≈ line 207), so the chat is blank between tool calls and during streaming before text arrives. Show the indicator whenever `busy` is true and the last assistant message has no streaming text yet. Check that tools are followed by a reply with the scripted model. Add a browser test that fails on the old behaviour.
2. **Twig indicator.** Follow BRIEF §5 exactly:
   - states; one leaf per finished tool; labels from the tool-label table; unknown tools show "Working on it"
   - `track_order` uses the real status label
   - elapsed seconds after 2 s, and "Taking longer than usual" after 12 s
   - Stop always available; after stopping: "Stopped. Your cart stays as it is."
3. **Screen readers.** Remove `aria-live="polite"` from the messages container. Add one separate status line that announces step labels and then the finished reply once.
4. **Trace.** Replace the per-tool boxes with one control per reply, collapsed by default to twig + "N steps in X s".
   - When opened: plain-verb rows with the tool name in small mono; arguments and results one level deeper.
   - Three outcomes: done; **needs your yes** (amber), used for `SECOND_CONFIRMATION_REQUIRED` (never red ✕); failed (red).
5. **Input bar.** One surface:
   - Chips above it. They fill the field and never send. Empty chat: "your usual" (from `/api/orders/usual`) plus two ideas. After a preview: "Make it two", "Something less spicy", "Show other options".
   - A textarea that grows from 1 to 5 lines. Enter sends, Shift+Enter adds a line, never send while `isComposing`. Input text is 16px. Counter appears from 900 of 1,000.
   - A rules line built from the real profile ("Always applied: Vegetarian · no dairy, egg · up to ₹500"), opening the profile sheet. On mobile it wraps and is never cut off.
   - A round send button that morphs into Stop in place. You can type while Genie is busy.
   - Build it with an `actions` slot for later buttons (mic, language), rendered empty for now.
6. **Messages.** Your bubble: `primary-soft`, right-aligned, ≤85% wide, radius 18px with a 5px bottom-right corner. Genie: plain text, ≤66ch, 2px `live` caret while streaming. Replace the unconditional `scrollIntoView` with "auto-scroll only within 80px of the bottom", otherwise show a "New reply" pill.
7. **Header:** replace the long subtitle with "Nothing is ordered until you confirm."
8. **Copy** (BRIEF §1 #8): one `plural()` helper ("1 restaurant", "1 item"). Every price goes through the INR formatter in `src/components/app/format.ts`, including server warning text shown in the UI. Format numbers found in those warnings in the UI layer; don't change the server message. Unit-test both.

## 3. Step 2: confirm card (`src/components/genie/`)

Replace `PreviewNotice` with a `ConfirmCard` that appears for **every** successful `preview_order`, not only over-budget ones. Keep `data-testid="ack-notice"` on its warning header.
- **States** (BRIEF §5): Ready · Over budget / over ₹2,000 · After first yes · Placing · Placed · Expired · Cart changed. Build it as a typed state machine with room for future states (§7 payment).
- **Content:** restaurant; items with diet mark, spice and the allergens each dish **does** contain; delivery, GST, total, arrival; live countdown. `preview_order` has no diet or allergen fields, so read them from the cart by `dish_id`.
- **Buttons send messages; they don't place orders.**
  - "Confirm, 1 of 2" sends "Yes, confirm".
  - "Place order" and "Place order, 2 of 2" send "Yes, place the order".
  - Add a test that both sent texts pass `isAffirmative()` and the label text "Confirm, 1 of 2" does not.
  - Buttons work only on the newest preview with no later message; older cards become read-only.
  - The two confirmations stay two separate replies. All enforcement stays on the server and in the gate.
- Expired and Cart changed show one button, "Check price again", which asks Genie to preview again. "Change it" focuses the input. At most two actions, and no scroll inside the card.

## 4. Step 3: mobile layout (below 860px)

BRIEF §7:
- The cart panel leaves the page flow. A **cart bar** sits directly above the input ("1 dish · ₹116.60 · 30 min · View cart") and is hidden when the cart is empty.
- The bar opens the existing `src/components/ui/sheet.tsx` as a bottom sheet (≤80% height; Esc and outside tap close it; focus trapped and returned).
- After ordering, the bar becomes the tracker ("Preparing · about 22 min · Track").
- The bar never covers messages or confirm buttons. Confirm buttons go full width.
- Use `100dvh`. Below 600px of height, hide the chips.
- Test at 390×844 and 390×600.

## 5. Step 4: tokens and fonts (whole app)

- Replace the theme tokens in `src/app/globals.css` with the BRIEF §2 table, light and dark. That includes `input` (control borders), `primary-soft`, `live`, `live-soft`, the success/warning/destructive pairs and `veg` / `egg` / `nonveg`. Keep shadcn token names where they exist so `src/components/ui/*` keeps working.
- `border` is for decorative dividers only. Control borders use `input`, which fixes the 1.49:1 contrast. No hard-coded colours outside the token file.
- Add axe (`@axe-core/playwright`, dev dependency) and a contrast check confirming the BRIEF §2 pairs meet AA in both themes.
- Rewrite `docs/DESIGN_SYSTEM.md` to match the real tokens; the brief notes it is currently wrong.

## 6. Step 5: shared components, then the shop pages

Build these once, as shared components, and use them in **both** Genie and the shop pages:
- **DietMark:** veg green circle in a square, egg amber circle plus the word "Egg", non-veg brown-red triangle. Shape carries the meaning, not colour alone. Text alternative included.
- **DishRow / DishCard:**
  - Line 1: diet mark, name, right-aligned price.
  - Line 2: restaurant · minutes · rating.
  - Line 3: "Spice 3 of 5" or "Not spicy" · "contains gluten, peanut" or "No allergens listed" (never "allergen-free").
  - Add turns into a quantity stepper.
  - Blocked dish: dashed border, the server's reason, no Add.
  - Leave room for one optional reason line (§7 "Why this dish"), not rendered yet.
  - In Genie: from `matching_dishes`, at most 3, no carousel.
- **CartSummary:** restaurant, items with diet mark and stepper, delivery and GST, total, budget bar ("₹383.40 left of your ₹500 budget"; over budget: full, amber, and says by how much), then checkout. A single `live-soft` flash when Genie changes the cart. Editing the cart turns an open confirm card into "Your cart changed". Empty state: "Your dishes appear here as Genie adds them."
- **OrderTimeline** (merge `order-card.tsx` and `app/order-tracking.tsx` onto it):
  - Title "Arriving about 22:09", then restaurant and total.
  - Current step: `live` dot with a halo. Past steps: ticked. Future steps: hollow with "~" times. The line to the next step fills by elapsed time.
  - Delivered is green. Cancelled is grey with "Cancelled at 21:40" and **no arrival time** (BRIEF §1 #7).
  - Cancel only while `can_cancel` is true. Real `<ol>` with `aria-current="step"`.
- **States:** empty chat "What are you craving, {city}?"; skeletons shaped like the content, shown after 200 ms; errors say what happened, whether anything was ordered, and one action.

Then apply the system to the rest of the app **without changing any flows or API calls**: shell / nav / profile sheet, `/login`, `/` restaurants, `/restaurants/[id]` menu, `/cart` (keep the acknowledgement checkboxes and the Review-again behaviour), `/orders` and `/orders/[id]`. The shop keeps its cuisine photos; use the same tokens, type, DietMark, DishRow, CartSummary and OrderTimeline. Walk every row of `docs/UI_CHECKLIST.md` again.

## 7. Bonus-feature UI specs (design now, build in PHASE8 Part B)

Don't render any of these until the feature itself works. When Part B builds them, they **must** use these specs and the shared components above:

| Feature | Where it lives | Spec |
| --- | --- | --- |
| **Voice (B2)** | Input bar `actions` slot | 40px round mic. Recording state uses `live` with a pulsing ring (still ring under reduced motion), plus a live transcript line under the textarea. An "EN / हि" toggle sets `en-IN` / `hi-IN`. A speaker toggle in the Genie header for read-aloud, off by default. Hidden where the browser doesn't support it, with a one-line explanation. A spoken "yes" never bypasses the confirm card; high-value orders still need a tap. |
| **Hinglish (B1)** | Everywhere | `affirm.ts` already handles Hinglish yes. UI chrome stays in English; Genie's replies can be Hinglish. Confirm-card button texts must keep passing `isAffirmative()`. Chips may show Hinglish examples ("Kuch teekha, ₹300 tak"). |
| **Time / weather suggestions (B3)** | Empty-chat chips | Up to 3 chips with a small leading label ("Rainy evening", "Lunch"). Same chip style. The chips are suggestions only, never auto-sent. |
| **Why this dish (B4)** | DishRow line 4 | "veg ✓ · no peanuts ✓ · ₹240 ✓ · ~25 min ✓" in `muted` 13px. Ticks in `success`. Computed by the server, never written by the LLM. |
| **Reorder / usual (B4)** | Orders list, order page, empty chat | A secondary "Reorder" button that always leads to a fresh confirm card (prices may have changed). |
| **MCP prompts/resources (B5)** | README only | No UI. |
| **PWA + /evals (B6)** | Manifest, `/evals` page | `theme_color` brinjal, `background_color` = page `background`, maskable icon from `src/app/icon.svg`. `/evals` uses the same tokens: KPI row (success, violations, avg tool calls, latency, cost) and a per-intent table with `.num` columns. Read-only. |
| **Group orders (B7)** | CartSummary + share sheet | Cart header shows member avatars (initials) and a "Share link" button that opens a sheet with copy link and expiry. Items are grouped by person, each with a subtotal. Only the owner sees the confirm card buttons; others see "Waiting for {owner} to confirm". Guests' blocked dishes use the same dashed DishRow. |
| **Payment (B8)** | Confirm card | A "Pay on delivery / Pay online (test mode)" segmented control above the buttons. Online only appears when keys are configured. Extra states: Paying (buttons disabled, twig), Payment failed (one action: Try again), Paid (success tick). A small "Test mode, no real money" note. |

Write these specs into `docs/DESIGN_SYSTEM.md` under "Bonus feature patterns", so Part B follows them.

## 8. Motion and accessibility checklist

- **Motion** (BRIEF §6): animate entrances, state changes and real work only, with at most one looping group on screen. **Never animate** prices or totals (no counting up), warnings, allergens, the countdown, or anything the user is reading or about to tap. Add a Playwright test with `reducedMotion: 'reduce'` asserting no infinite animations run.
- **Keyboard path:** chips → input → send/stop → trace toggle → confirm buttons → cart bar/sheet, plus the shop pages.
- Visible focus ring in `live`. Touch targets 44px on touch screens. Trace toggle exposes its expanded state.
- axe: no serious or critical violations on `/genie`, `/`, `/restaurants/[id]`, `/cart` and `/orders/[id]`, in both themes.

## 9. Done when

- [ ] Steps 1–5 are committed on `frontend-design`, each with 1440/390 light/dark screenshots that match `design/preview.html`.
- [ ] Every item in BRIEF §1 "What needs fixing today" is fixed and has a test or screenshot.
- [ ] Lint, typecheck, unit, browser and axe pass. `pnpm test:e2e` and `/mcp-smoke` against localhost still pass, proving nothing server-side changed.
- [ ] `docs/screenshots/` is refreshed. `docs/DESIGN_SYSTEM.md` (including §7) and `docs/UI_CHECKLIST.md` are updated. `docs/DECISIONS.md` explains the twig, why the confirm buttons send messages, and why enforcement stays on the server.
- [ ] `design/inspiration/` is gitignored and not in any commit (`git log --all -- design/inspiration` is empty).

Then stop and show me:
1. the final screenshots
2. anything you changed or skipped from the brief, and why
3. `git log --oneline main..frontend-design`

Ask: **"Start PHASE8 Part B on a `phase-8` branch from `frontend-design`?"** Don't push.
