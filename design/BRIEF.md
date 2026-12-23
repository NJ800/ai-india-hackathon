# Genie design brief

Status: proposal, waiting for approval. No product code has changed.
See it moving: open `design/preview.html` in a browser.

## 1. Direction: warm, exact, alive

- **Warm:** cream surfaces and a deep brinjal colour, so it feels like food and not like a dashboard.
- **Exact:** prices, limits and allergens are always visible and always aligned. Trust is the product.
- **Alive:** the interface shows real work as it happens. Nothing moves for decoration.

### What needs fixing today

| # | Problem | Evidence |
| --- | --- | --- |
| 1 | The chat goes blank between steps | "Genie is thinking…" only shows while `status === "submitted"`. Once the first tool finishes, nothing signals work |
| 2 | The preview has no card or button | `PreviewNotice` only renders for over-budget or ₹2,000+ orders; a normal order is one line of text |
| 3 | The trace is louder than the answer | Three full-width boxes with code names above one sentence |
| 4 | Allergens the dish does contain are not shown in chat | Vada Pav (Large) contains gluten and peanut; Genie's reply does not say so |
| 5 | An expected second confirmation looks like a failure | `SECOND_CONFIRMATION_REQUIRED` renders red with ✕ |
| 6 | On mobile the cart is below a full-height chat | `aside` stacks under the chat below `lg` |
| 7 | A cancelled order still says "arrives ~22:09" | `order-card.tsx` always prints the arrival time |
| 8 | Small copy errors | "1 restaurants", "1 items"; the server warning prints "₹2180.9" instead of "₹2,180.90" |

## 2. Colour

Two colours with two jobs: **brinjal means you act, peacock means Genie is working.** Status colours only ever mean status.

This replaces the current burnt orange. Orange is the colour people already link with Swiggy, and the name Twiggy is close enough without it.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | `#FAF7F2` | `#17131A` | Page |
| `card` | `#FFFFFF` | `#201B23` | Panels, cards |
| `muted` | `#F1ECE4` | `#2A242D` | Hover, disabled |
| `foreground` | `#211A1E` | `#F4EFF1` | Text |
| `muted-foreground` | `#62565C` | `#B5AAB1` | Secondary text |
| `border` | `#E4DCD3` | `#3A333D` | Decorative dividers only |
| `input` | `#8E8188` | `#80747D` | Borders of inputs, checkboxes, outline buttons |
| `primary` | `#6A2450` | `#E9A6CB` | Main action |
| `primary-foreground` | `#FFFFFF` | `#17131A` | Text on primary |
| `primary-soft` | `#F7ECF2` | `#3A2232` | Your messages, focus halo |
| `live` (accent) | `#17597A` | `#8CC7E6` | Thinking, trace, current order step, focus ring |
| `live-soft` | `#E8F1F6` | `#1B2F3B` | Cart change flash, mobile cart bar |
| `success` / soft | `#1B6B3A` / `#E6F4EA` | `#7FD69B` / `#1A3324` | Delivered, within budget |
| `warning` / soft | `#8A4B00` / `#FFF4DC` | `#F3BE62` / `#38290F` | Over budget, over ₹2,000, expired |
| `destructive` / soft | `#B3201F` / `#FDEDEC` | `#FF9A92` / `#421E1D` | Blocked dish, error, cancel |
| `veg` | `#1B7A3D` | `#6FD08F` | Green circle in a square |
| `egg` | `#A86200` | `#F0B24A` | Amber circle in a square, plus the word "Egg" |
| `nonveg` | `#8F2A1B` | `#F0907F` | Brown-red triangle in a square |

### Contrast (computed with the WCAG 2 formula)

AA needs 4.5:1 for text and 3:1 for control borders and graphics.

| Pair | Light | Dark |
| --- | --- | --- |
| Text on card / page | 17.06 / 15.96 | 14.86 / 16.13 |
| Secondary text on card / page | 6.99 / 6.54 | 7.53 / 8.17 |
| Button text on primary | 10.60 | 9.42 |
| Primary on primary-soft | 9.20 | 7.41 |
| Live on card / live-soft | 7.65 / 6.68 | 9.20 / 7.54 |
| Success on its soft | 5.76 | 7.77 |
| Warning on its soft | 6.23 | 8.28 |
| Destructive on its soft | 5.89 | 7.17 |
| Input border on card / page | 3.72 / 3.48 | 3.79 / 4.12 |
| Veg / egg / non-veg mark on card | 5.39 / 4.76 / 8.35 | 8.93 / 8.99 / 7.24 |

Issues in the current tokens:

- Input borders are 1.49:1 on card, below the 3:1 needed for controls.
- `docs/DESIGN_SYSTEM.md` lists primary as `#C2410C`, but the token renders as about `#CA3500`. Success, warning and destructive differ too.

If you prefer to keep orange, everything else here still works. Only `primary` and `primary-soft` stay as they are.

## 3. Typography

- **Display: Anek Latin**, weight 650. Made by the Indian foundry Ek Type, sturdy at small sizes, with a matching Devanagari family if Hindi comes later. Replaces Newsreader.
- **Body: Geist**, 400 / 550 / 650. Already in the app. Keep `.num` on every price, time and count.
- Load both with `subsets: ["latin", "latin-ext"]`. The ₹ glyph is in the `latin-ext` file of both fonts, and only listed subsets are preloaded.

| Role | Size / line | Font |
| --- | --- | --- |
| Hero (empty chat) | 32 / 36, 28 on mobile | Anek 650 |
| Page title | 26 / 30 | Anek 650 |
| Card title | 19 / 22 | Anek 650 |
| Total | 18 / 26 | Geist 650 |
| Message, dish name | 15 / 22 | Geist 400 |
| Input text | 16 / 24 (smaller makes iOS zoom in) | Geist 400 |
| Meta, trace | 13 / 19 | Geist 400 |

Nothing below 12.5px.

## 4. Spacing, radius, shadow

- **Space:** 4, 8, 12, 16, 20, 24, 36. Card padding 16, chat padding 20, message gap 14.
- **Radius:** 8 small controls, 16 cards and panels, 20 input bar, full for buttons and chips. Your bubble is 18 with a 5px corner at bottom right.
- **Shadow:** none on page content. Only sheets, dialogs and menus: `0 8px 28px rgb(33 26 30 / .14)`.
- **Targets:** buttons 40px high, 44px on touch screens. Chips 36px, 44px on touch.

## 5. Components

### Thinking indicator: the growing twig

A small twig that grows **one leaf per finished tool call**. It comes from the Twiggy name and shows real progress.

| State | Picture | Label |
| --- | --- | --- |
| Request sent | Stem draws, first bud pulses | "Reading your request" |
| Tool running | Bud pulses | The step, for example "Searching Bengaluru kitchens" |
| Tool finished | Bud opens into a leaf | Same line, next label |
| Between tools | Next bud pulses | "Working out the next step" |
| Text starts | Folds into the trace summary | "3 steps in 5.3 s" |
| Stopped | Twig disappears | "Stopped. Your cart stays as it is." |

- Show it whenever `busy` is true and no text is streaming. This closes the blank gap.
- Labels come from the tool name and our own data, never from restaurant text.
- Show seconds after 2 s. After 12 s add "Taking longer than usual". Stop stays available.
- More than three steps: the twig stays full and the count carries on in the label.

| Tool | Running | Done |
| --- | --- | --- |
| `search_restaurants` | Searching {city} kitchens | Searched restaurants · 1 match |
| `get_menu` | Reading the menu | Read the menu · 25 dishes |
| `add_to_cart` | Adding to your cart | Added to cart · 1 item, ₹116.60 |
| `update_cart_item` | Updating your cart | Updated cart |
| `preview_order` | Checking the price and delivery time | Checked the order · ₹116.60, 30 min |
| `place_order` | Placing your order | Placed the order |
| `track_order` | Checking your order | On its way |

Any other tool falls back to "Working on it". `track_order` uses the real status label.

### Input bar

Replaces the separate field and Send button with one surface:

1. **Suggestion chips** above it. They fill the field and do not send. Empty chat: your usual, then two ideas. After a preview: "Make it two", "Something less spicy", "Show other options".
2. **Text area** that grows from 1 to 5 lines. Enter sends, Shift+Enter adds a line, and Enter while composing Hindi or other IME text does not send.
3. **Rules line** inside the bar: "Always applied: Vegetarian · no dairy, egg · up to ₹500". It links to profile editing and wraps on mobile, never cut off.
4. **Round button** that changes from arrow to stop in place. You can type while Genie works; sending waits.

Character count appears from 900 of 1,000. A microphone is only added when voice input is built. No fake buttons.

### Chat bubble

- You: `primary-soft`, right, at most 85% wide.
- Genie: plain text, no bubble, at most 66 characters wide.
- Order inside a reply: trace summary, text, then card.
- Auto-scroll only when already within 80px of the bottom. Otherwise show "New reply".

### Streaming text

- Text arrives as it streams, with a 2px `live` caret at the end. No typewriter delay added on top.
- Screen readers hear the step labels and then the finished reply once, not every token. Move `aria-live` off the message list to a separate status line.

### Tool-call trace

- Collapsed by default: twig plus "3 steps in 5.3 s". One control for the whole reply, not one box per tool.
- Open: a list of plain verbs, with the tool name in small mono text. Arguments and result sit one level deeper, for reviewers.
- Three outcomes: done, **needs your yes** (amber), and failed (red). `SECOND_CONFIRMATION_REQUIRED` is amber.
- Keep `data-testid="tool-call"`, `data-tool` and `data-status` on the rows; the browser tests use them.

### Dish card

Used when Genie offers options, from `matching_dishes`. Up to 3 in a list, no carousel.

- Line 1: diet mark, name, price aligned right.
- Line 2: restaurant · minutes · rating.
- Line 3: "Spice 3 of 5" · "contains gluten, peanut".
- Action: **Add**, which becomes a quantity stepper.
- Spice 0 reads "Not spicy". An empty allergen list reads "No allergens listed", never "allergen-free": fish, for example, has no tag in the data.
- Blocked dishes: dashed border, the server's reason, no Add.
- No dish photos. We only have one illustrative photo per cuisine.

### Cart panel

- Order: restaurant, items, delivery and GST, **total**, budget bar, checkout.
- Items get the diet mark and a stepper.
- Budget bar: green with "₹383.40 left of your ₹500 budget". Over budget it is full, amber, and says by how much.
- When Genie changes the cart, the panel flashes `live-soft` once.
- Editing the cart makes an open confirm card out of date (see below).
- Empty: "Your dishes appear here as Genie adds them."

### Confirm card

The most important screen. It appears for **every** successful `preview_order`.

- Contents: restaurant, items with diet mark, spice and allergens, delivery, GST, total, arrival, countdown.
- `preview_order` returns no diet or allergen fields. Read them from the cart, matched by `dish_id`.
- Two actions: **Change it** (focuses the input) and **Place order**.

| State | Card |
| --- | --- |
| Ready | "Price held for 4:32", both buttons |
| Over budget or over ₹2,000 | Amber header naming each reason, button "Confirm, 1 of 2" |
| After the first yes | "Not placed yet. Confirm once more to spend ₹2,180.90", button "Place order, 2 of 2" |
| Placing | Buttons disabled, twig running |
| Placed | "You confirmed this order", no buttons |
| Expired | "Price expired", one button: Check price again |
| Cart changed | "Your cart changed", one button: Check price again |

How it fits the existing gate, with no server change:

- The button's label and the message it sends are different. "Confirm, 1 of 2" sends "Yes, confirm"; "Place order" sends "Yes, place the order". Both messages pass `isAffirmative()`; the label "Confirm, 1 of 2" does not.
- Buttons work only on the newest preview, and only if no other message followed it.
- The two steps stay two separate replies, because the gate requires the second yes to answer its own warning.
- The button is a shortcut for typing yes. All enforcement stays on the server.

### Order timeline

- Title is the arrival: "Arriving about 22:09". Then restaurant and total.
- Current step: `live` dot with a halo, bold label. Past steps: filled with a tick. Future steps: hollow with "~" times.
- The line to the next step fills in proportion to elapsed time.
- Delivered: green. Cancelled: grey, "Cancelled at 21:40", no arrival time, and it moves away once a new cart starts.
- Cancel shows only while `can_cancel` is true.

### Empty, loading and error states

- **Empty chat:** "What are you craving, {city}?", your usual, two ideas, input bar. Nothing else.
- **Loading lists:** skeletons shaped like the content, shown after 200 ms.
- **Error:** what happened, whether anything was ordered, one action. Example: "Genie lost the connection. Nothing was ordered. Try again."

## 6. Motion

| What | Duration | Easing |
| --- | --- | --- |
| Hover, press, arrow to stop | 180 ms | `cubic-bezier(.2,.8,.2,1)` |
| Message, card or sheet entering (8px rise and fade) | 240 ms | same |
| Leaf opening, budget bar | 320 ms | same |
| Stem drawing | 500 ms, once | same |
| Bud pulse | 1.2 s loop | ease-in-out |
| Label shimmer | 1.8 s loop | linear |
| Cart flash | 900 ms, once | ease-out |

- **Animates:** entrances, state changes, and real work in progress. At most one looping element group on screen.
- **Never animates:** prices and totals (no counting up), warnings, allergens, the countdown, and anything the user is reading or about to tap.
- CSS only. No animation library is needed.

**Reduced motion:** no loops, no movement. The twig shows a still bud and full leaves, the label is plain text, and state changes are instant.

Fix alongside: the current global rule sets animation duration to 0.01 ms but leaves infinite loops running, so `animate-pulse` skeletons still cycle. Add `animation-iteration-count: 1 !important`.

## 7. Mobile (below 860px)

- One column. The cart panel leaves the page flow.
- A **cart bar** sits directly above the input bar: "1 dish · ₹116.60 · 30 min · View cart". It is hidden while the cart is empty.
- Tapping it opens a bottom sheet, up to 80% of the height, using the existing `Sheet` component.
- After ordering, the bar becomes the tracker: "Preparing · about 22 min · Track".
- The bar never floats over messages or the confirm button.
- Confirm card buttons share the full width.
- Use `100dvh` so the input stays above the keyboard. Below 600px of height, hide the chips.

## 8. Originality

- The twig indicator, the brinjal and peacock roles and all wording are our own.
- No logos, illustrations, brand colours or layouts are copied from the references.
- `design/preview.html` uses only our own drawing, our dataset and open-licensed Google Fonts.

## 9. Suggested build order

1. Thinking indicator, trace summary and input bar.
2. Confirm card with every state.
3. Mobile cart bar and sheet.
4. Colour and font tokens.
5. Dish cards, timeline and cart panel details.

After each step: lint, typecheck, unit tests and browser tests, plus a check at 390px and in dark mode.

## 10. Decisions needed

1. Brinjal, or keep orange?
2. Anek Latin, or keep Newsreader for headings?
3. The twig as the thinking indicator?
