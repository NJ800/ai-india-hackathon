# Design system

Twiggy's web UI is **warm, exact and alive**:

- **Warm:** cream surfaces and a deep brinjal colour, so it feels like food and not like a dashboard.
- **Exact:** prices, limits and allergens are always visible and always aligned.
- **Alive:** the interface shows real work as it happens. Nothing moves for decoration.

The source of truth is `docs/design/BRIEF.md`, with a working visual reference in `docs/design/genie-preview.html`. Tokens are in `src/app/globals.css`. Components are shadcn/ui in `src/components/ui/`, plus our own in `src/components/app/bits.tsx` and `src/components/genie/`.

The research screenshots behind the brief (`docs/design/genie-design-research/`) are private captures of other sites. They are gitignored and never published; we borrowed patterns, not looks.

## Colour: two colours, two jobs

**Brinjal means you act. Peacock means Genie is working.** Status colours only ever mean status. Every pair below is checked against WCAG AA by `src/app/contrast.test.ts`, read from `globals.css` in both themes.

| Token                         | Light                             | Dark                              | Use                                                    |
| ----------------------------- | --------------------------------- | --------------------------------- | ------------------------------------------------------ |
| `background`                  | `#FAF7F2`                         | `#17131A`                         | Page                                                   |
| `card`                        | `#FFFFFF`                         | `#201B23`                         | Panels, cards                                          |
| `muted`                       | `#F1ECE4`                         | `#2A242D`                         | Hover, disabled                                        |
| `foreground`                  | `#211A1E`                         | `#F4EFF1`                         | Text                                                   |
| `muted-foreground`            | `#62565C`                         | `#B5AAB1`                         | Secondary text                                         |
| `border`                      | `#E4DCD3`                         | `#3A333D`                         | Decorative dividers only                               |
| `input`                       | `#8E8188`                         | `#80747D`                         | Borders of inputs, checkboxes, outline buttons (≥ 3:1) |
| `primary`                     | `#6A2450`                         | `#E9A6CB`                         | Main action: Place order, Send, Review, cart count     |
| `primary-soft`                | `#F7ECF2`                         | `#3A2232`                         | Your chat messages                                     |
| `live` (also `ring`)          | `#17597A`                         | `#8CC7E6`                         | Thinking twig, trace, current order step, focus ring   |
| `live-soft`                   | `#E8F1F6`                         | `#1B2F3B`                         | Cart change flash, mobile cart bar                     |
| `success` / `success-soft`    | `#1B6B3A` / `#E6F4EA`             | `#7FD69B` / `#1A3324`             | Delivered, within budget                               |
| `warning` / `warning-soft`    | `#8A4B00` / `#FFF4DC`             | `#F3BE62` / `#38290F`             | Over budget, over ₹2,000, expired, "needs your yes"    |
| `destructive` / `danger-soft` | `#B3201F` / `#FDEDEC`             | `#FF9A92` / `#421E1D`             | Blocked dish, error, cancel                            |
| `veg` / `egg` / `nonveg`      | `#1B7A3D` / `#A86200` / `#8F2A1B` | `#6FD08F` / `#F0B24A` / `#F0907F` | Diet marks                                             |

No hard-coded colours outside the token file. The PWA manifest, app icon and Razorpay checkout use brinjal too.

## Type, space, shape

- **Headings:** Anek Latin (Ek Type), weight 650. It is sturdy at small sizes and has a matching Devanagari family. **Body:** Geist 400 / 550 / 650. Both load `latin` + `latin-ext`, which holds the ₹ glyph.
- **Sizes:** empty-chat hero 32/36 (28 on mobile), card title 19/22, total 18/26, message 15/22, input 16/24 (smaller makes iOS zoom in), meta and trace 13/19. Nothing below 12.5 px except the "Egg" label.
- **Numbers:** every price, total, ETA, rating, count and time uses `.num` (tabular figures). Money is `₹1,234` or `₹1,234.50`, never one decimal. Amounts inside model and server text are reformatted in the UI by `formatRupeesInText()`.
- **Space:** 4, 8, 12, 16, 20, 24, 36. Card padding 16, chat padding 20, message gap 14.
- **Radius:** 8 for small controls, 16 for cards and panels, 20 for the input bar, full for buttons and chips. Your chat bubble is 18 with a 5 px bottom-right corner.
- **Shadow:** none on page content; only sheets, dialogs and floating pills.
- **Targets:** buttons 40 px, 44 px on touch screens (`pointer-coarse:`). Chips 36 px, 44 px on touch.
- **Icons:** lucide only; decorative ones are `aria-hidden`. No emoji in the UI.

## Motion (CSS only)

| What                                                        | Duration     | Easing                     |
| ----------------------------------------------------------- | ------------ | -------------------------- |
| Hover, press, Send turning into Stop                        | 180 ms       | `cubic-bezier(.2,.8,.2,1)` |
| Message or card entering (`enter-rise`: 8 px rise and fade) | 240 ms       | same                       |
| Leaf opening, budget bar                                    | 320 ms       | same                       |
| Twig stem drawing                                           | 500 ms, once | same                       |
| Bud pulse                                                   | 1.2 s loop   | ease-in-out                |
| Streaming caret                                             | 1 s blink    | steps                      |
| Cart flash (`cart-flash`)                                   | 900 ms, once | ease-out                   |

- **Animates:** entrances, state changes, and real work in progress, with at most one looping group on screen.
- **Never animates:** prices and totals (no counting up), warnings, allergens, the countdown, or anything the user is reading or about to tap.
- **Reduced motion:** no loops and no movement. The global rule sets `animation-iteration-count: 1`, and the twig is a still drawing. `tests/browser/a11y.spec.ts` checks that nothing loops.

## Genie

| Piece                                       | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Twig** (`genie/twig.tsx`)                 | The thinking indicator. One leaf per finished tool call, and a pulsing bud where the next one grows. The label is the real current step, built from our data (never restaurant text). Seconds appear after 2 s; "Taking longer than usual" after 12 s. Stop leaves "Stopped. Your cart stays as it is."                                                                                                                                                                                   |
| **Trace**                                   | Collapsed per reply to twig + "How I did this · N steps in X s". Open: a plain verb, then the tool name in small mono, then arguments and result one level deeper. Three outcomes: done (green), **needs your yes** (amber: `SECOND_CONFIRMATION_REQUIRED`, `ACK_REQUIRED`, `USER_NOT_CONFIRMED`), failed (red).                                                                                                                                                                          |
| **Input bar**                               | One surface:<br>• chips that fill the box and never send;<br>• a textarea that grows from 1 to 5 lines (Enter sends, Shift+Enter adds a line, never sends while composing Hindi IME text);<br>• the rules line "Always applied: Vegetarian · no peanut · up to ₹500", which opens the profile sheet;<br>• the mic in the actions slot;<br>• a round Send that turns into Stop.                                                                                                            |
| **Messages**                                | Yours: `primary-soft`, ≤ 85 % wide. Genie's: plain text, ≤ 66ch, with a 2 px `live` caret while streaming. Auto-scroll only while you're within 80 px of the bottom, otherwise a "New reply" pill. Screen readers hear the step labels, then the finished reply once.                                                                                                                                                                                                                     |
| **Confirm card** (`genie/confirm-card.tsx`) | Under every successful `preview_order`. Shows the restaurant; items with diet mark, spice and the allergens each dish contains (read from the cart by `dish_id`); delivery, GST, total, arrival and a live "Price held for m:ss". States: ready · needs-ack ("Confirm, 1 of 2") · after first yes (type yes; no button) · placing · placed · expired / cart changed ("Check price again") · replaced. **The buttons only send words** ("Yes, cash on delivery"); the server gate decides. |
| **Mobile** (< 860 px)                       | The cart leaves the page. A bar above the input ("1 dish · ₹380.15 · 42 min · View cart") opens a bottom sheet (≤ 80 % height, Esc closes, focus returns to the bar), and becomes the tracker after ordering. `100dvh`; chips hide below 600 px of height.                                                                                                                                                                                                                                |

## Shared components

| Component                                                                      | Rule                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VegMark`                                                                      | Veg is a green circle in a square, egg an amber circle plus the word "Egg", non-veg a brown-red triangle. Shape carries the meaning, not colour alone, and it has an `aria-label`.                                                           |
| Dish facts                                                                     | Line 3 reads "Spice 3 of 5" or "Not spicy", then "contains gluten, peanut" or "No allergens listed" (never "allergen-free": the data may not tag everything). A blocked dish has a dashed border, the server's reason, and no Add.           |
| `BudgetBar` (`genie/cart-panel.tsx`)                                           | "₹383.40 left of your ₹500 budget" in green; over budget it is full and amber and says by how much. Shown in Genie's cart and at checkout.                                                                                                   |
| `OrderTimeline`                                                                | A real `<ol>` with `aria-current="step"`. The current step is a peacock dot with a halo; past steps are ticked; future steps are hollow with "~" times. The line to the next step fills by elapsed time. Delivered is green, cancelled grey. |
| `orderHeadline()`                                                              | "Arriving about 22:09", "Delivered at 22:09", or "Cancelled at 21:40". A cancelled order never shows an arrival time.                                                                                                                        |
| `EmptyState`, `ErrorState`, `ListSkeleton`, `QuantityStepper`, `ConfirmDialog` | As before: say what happened and give one action; skeletons shaped like the content; labelled steppers; confirm every destructive action.                                                                                                    |

## Safety UI (stays prominent)

- The profile line and Genie's rules line always show diet, allergens and budget: the rules the server enforces.
- Menus split dishes into **Available for you** and **Not for your profile**, with the server's reasons.
- Checkout: Review order, then one checkbox per required acknowledgement, then Place order. In Genie, the confirm card shows the same facts, and the second OK on an over-budget or over-₹2,000 order must be typed.
- Restaurant descriptions are untrusted data, shown as plain text in a quote labelled "From the restaurant".
- No jokes, emoji or animation in warnings, blocks or confirmations.

## Accessibility

- Skip link, landmarks, one `h1` per page, labels on every input.
- Visible focus ring in `live`. Keyboard path in Genie: chips → input → mic → Send/Stop → trace toggle → confirm buttons → cart bar and sheet.
- axe (WCAG 2 A/AA) finds no serious or critical issues on `/genie`, `/`, `/restaurants/[id]`, `/cart` and `/orders/[id]`, in light and dark (`tests/browser/a11y.spec.ts`).
- At 375–390 px nothing scrolls sideways.

## Bonus feature patterns

| Feature                    | Pattern                                                                                                                                                                                                                                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Voice                      | Mic in the input bar's actions slot. While recording it uses `live` with a pulse (still under reduced motion), plus a live transcript line. A language select (English / हिंदी-Hinglish) and "Read replies aloud" sit under the bar. A spoken yes never bypasses the confirm card: an over-limit order needs a tap. |
| Hinglish                   | UI chrome stays English; Genie replies in the user's language. Confirm-card texts pass the gate's `confirmsOrder()`.                                                                                                                                                                                               |
| Time / weather suggestions | Empty-chat chips with a small leading label. They fill the box and are never auto-sent.                                                                                                                                                                                                                            |
| Why this dish              | An extra muted line on dish rows, computed by the server, never written by the LLM.                                                                                                                                                                                                                                |
| Reorder / usual            | A secondary "Order this again" that always leads to a fresh summary (prices may have changed).                                                                                                                                                                                                                     |
| Payment                    | A "Pay on delivery / Pay online (test mode)" segmented control on the confirm card, shown only when keys are configured. Online pays at checkout, with a "Test mode, no real money" note.                                                                                                                          |
| PWA, `/evals`              | `theme_color` brinjal and `background_color` the page background. `/evals` uses the same tokens and `.num` columns.                                                                                                                                                                                                |
| Group orders               | Same tokens and dish rows; guests' blocked dishes use the dashed row.                                                                                                                                                                                                                                              |

## Design v2: food accents, photos, motion (docs/design/v2/BRIEF_V2.md)

**Roles stay the same.** Brinjal = you act (buttons, the selected chip, the price-hold ring). Peacock = Genie working. Status and diet colours are unchanged. The new food accents are **decoration only**.

- **Food accents:** `turmeric`, `saffron`, `chilli`, `mint` and their `*-soft` tints; hero `hero-a` → `hero-b` with `hero-ink` text; `--kolam` for the pattern. Contrast pairs are in `src/app/contrast.test.ts`.
- **Accent guard:** `src/app/accents.test.ts` allows accent classes only in the decorative components it lists (kolam, cuisine icons, celebrate, home, rails, chips, menu header, route map, Genie layout). Never in `VegMark`, `StatusBadge`, `OpenBadge`, `QuantityStepper`, any file in `src/components/ui/`, nor on any `<button>`.
- **Type:** `text-display` (hero, Anek Latin 750, clamp 42 → 80 px) and `text-section` (section titles, clamp 28 → 40 px).

**Photos.** 119 licensed Wikimedia Commons photos (`data/images/manifest.json`), served as 640/1200 px WebP:

- `pnpm images:fetch` downloads them and checks their SHA-1;
- `pnpm images:check --write` regenerates `src/lib/photos.generated.ts`, `src/lib/photo-credits.generated.ts` and `docs/IMAGE_CREDITS.md`.

| Photo rule      | How                                                                                                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card photo      | `pickRowImages()` (`src/components/app/pick-image.ts`): the featured dish's photo, else a cuisine pool photo; no repeats in a row; a photo's diet never exceeds the card's (veg < egg < non-veg; unknown counts as veg) |
| Menu            | Every available dish has its photo; blocked dishes have none                                                                                                                                                            |
| No layout shift | `<Photo>` is a plain `<img>` with `srcset`, width/height and a blur background                                                                                                                                          |
| Near matches    | The alt text and `/credits` say what the photo really shows; the footer says "Photos are illustrative · Photo credits"                                                                                                  |

**Pages.**

| Page     | Design                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home     | Turmeric hero with a kolam at quarter strength behind the text and the thali cropped by the edge. One row of cuisine chips with a sliding pill (replaces the photo circles and the cuisine select). 4:3 photo cards with frosted rating and dish chips. Rails: 4 cards on desktop, 1 + peek on phones, mint ("Fastest") and turmeric ("Under ₹200") bands. Rail skeletons hold space on first load (CLS 0). |
| Menu     | Turmeric-soft header with one labelled photo. Dish rows with photos. A cart bar docked at the bottom: `<body>` padding and `scroll-padding-bottom` match it, so it never covers a row (`tests/browser/menu.spec.ts`).                                                                                                                                                                                       |
| Genie    | The confirm card's photo and title scale in, and its ring empties with the price hold. Once placed: a tick, then one spice burst. A newly added dish arrives in the cart panel.                                                                                                                                                                                                                             |
| Tracking | A drawn route on mint: "The route is a drawing, timed from the order. It isn't a live map." The scooter goes where elapsed time puts it. Cancelled: no scooter, no arrival time. Dashed receipt card.                                                                                                                                                                                                       |

**Motion.** CSS, the Web Animations API and React `<ViewTransition>` only; no animation library.

| What                                                      | Duration                   |
| --------------------------------------------------------- | -------------------------- |
| Card hover lift (-4 px, photo 1.03) / press 0.98          | 220 ms / 400 ms photo      |
| Cards rising into a rail (14 px, 40 ms stagger)           | 320 ms                     |
| Chip pill sliding                                         | 300 ms                     |
| Fly to cart, then badge pop                               | 480 ms, then 280 ms        |
| Confirm card photo + title scale in                       | 260 ms                     |
| Price-hold ring                                           | 1 s steps, linear          |
| Tick draw, then spice burst (26 bits, once)               | 380 ms, then ≤ 1.1 s       |
| Route fill / scooter                                      | 900 ms / 1.8 s, then rests |
| Home → menu photo morph (`<ViewTransition>`, progressive) | 360 ms                     |

- **Never animates:** prices, totals, allergens, warnings, or the over-budget and ₹2,000 steps.
- **Burst only after a placed order:** a card turns "placed" only when `place_order` succeeded with its confirmation id, so an order that needs two yeses never bursts after the first.
- **Reduced motion:** zero running animations and zero particles (`tests/browser/a11y.spec.ts`, `menu.spec.ts`).

## Avoid

Glow, emoji in the UI, accent colours on anything that acts or informs (buttons, status, diet, warnings), motion on money or warnings, looping decoration, custom selects, spinners on lists, fake buttons (nothing that does nothing), and fake or placeholder data. Gradients and frosted surfaces only in the places v2 names: the hero and the card chips.

## Redesign v3 (branch `redesign-v3`)

v3 keeps the rules above and adds a stronger identity. Every screen should still read as Twiggy with the logo hidden.

**Colour jobs**

| Colour  | Token                                 | Job                                               |
| ------- | ------------------------------------- | ------------------------------------------------- |
| Maroon  | `maroon`, `maroon-ink`                | Home hero, Genie header, sign-in panel, brand bar |
| Green   | `green-band`, `green-ink`             | Speed and tracking: live order bar, stage picture |
| Mustard | `mustard`, `mustard-ink`              | Restaurants: menu banner, time-of-day band        |
| Pink    | `action`, `action-ink`                | The one main action on a screen, nothing else     |
| Surface | `surface-1`, `surface-2`, `surface-3` | Three levels separated by tone, not borders       |

**Shapes and marks**

- **One photo shape:** `rounded-photo` (14 px).
  - Fallback: `PhotoPlaceholder`, a steel plate with the cuisine icon.
  - Scene photos for empty and error pages: `ScenePhoto`.
- **Steel plates** (`SteelPlates`) are the brand texture. Kolam is retired.
- **Tiffin mark** (`TiffinMark`) is Genie's mark.
  - States: idle, listening, working, done.
  - It pauses off screen and stops under reduced motion.
  - No sparkle icons.

**The kitchen ticket** (`Ticket`, `TicketLine`, `PriceSummary`, `Stamp`) is one object that follows the order:

- Genie prints it.
- The cart edits it (`CartLines`).
- Confirming stamps it.
- Tracking moves it.
- Orders stacks it.

**Numbers**

- Totals and minutes roll digit by digit (`RollingNumber`), using transform only.
- The real value is in a visually hidden span, so screen readers, copy and tests read it.
- Display type (Anek Latin) for titles, prices and times.

**Motion**

- About 150 ms exits, 200–250 ms fades, up to 400 ms movement; transform and opacity only.
- Reduced motion removes movement and keeps fades.
- Loops pause off screen.

**Honesty rules**

- Progress comes from the real status only (`stageProgress`).
- Minutes come from `expected_delivery_at`.
- The stage picture follows the status: cooking, riding, delivered, cancelled.
- The route keeps its "not a live map" note.
- Same-named dishes are told apart by the real fields that differ (`menu-groups.ts`).
