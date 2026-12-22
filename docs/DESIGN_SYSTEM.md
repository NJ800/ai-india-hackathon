# Design system

Twiggy's web UI is light, warm and editorial. It's a food app that feels calm and trustworthy, not a marketing page. Tokens are defined in `src/app/globals.css`. Components are shadcn/ui (radix base, "nova" preset) in `src/components/ui/`, plus a few of our own in `src/components/app/bits.tsx`.

## Where this came from

Generated with **ui-ux-pro-max** (MIT, `ui-ux-pro-max-cli@2.15.0`), then adapted:

```
npx ui-ux-pro-max-cli@2.15.0 init --ai claude          # installs .claude/skills/ui-ux-pro-max (gitignored)
python .claude/skills/ui-ux-pro-max/scripts/search.py \
  "Indian food delivery ordering app, restaurant and menu browsing, checkout, light warm editorial, data-dense lists" \
  --design-system -f markdown -p "Twiggy"
python .claude/skills/ui-ux-pro-max/scripts/search.py "editorial minimal warm neutral dense list app" --domain style
python .claude/skills/ui-ux-pro-max/scripts/search.py "restaurant menu editorial serif sans body readable" --domain typography
```

| From the tool                                                                                                 | Decision                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pattern "Funnel (3-step conversion)", style "Vibrant & Block-based", red primary, pink background             | **Rejected.** These are landing-page defaults. Ordering food is a task, not a funnel, and red is our "blocked/allergen" colour, so it can't also be the brand colour. |
| Style "Minimalism & Swiss": one accent, no gradients, no shadows, clear hierarchy, max-width ~1200 px         | **Used** as the base style.                                                                                                                                           |
| Font pairings "Restaurant Menu" (serif display + sans body) and "News Editorial" (Newsreader)                 | **Used:** Newsreader for headings, Geist for body text and numbers.                                                                                                   |
| Pre-delivery checklist: SVG icons, no emoji, visible focus, 4.5:1 contrast, reduced motion, 375/768/1024/1440 | **Used** as the review checklist (see below).                                                                                                                         |

## Colour: one accent, colour means something

| Token                    | Light                             | Use                                                            |
| ------------------------ | --------------------------------- | -------------------------------------------------------------- |
| `background`             | `#FBF8F3` warm off-white          | page                                                           |
| `card`                   | white                             | lists, panels                                                  |
| `foreground`             | `#1C1917`                         | text                                                           |
| `muted-foreground`       | warm grey, ≥ 5.5:1                | secondary text                                                 |
| `primary`                | saffron `#C2410C`, 5.2:1 on white | **primary actions only**: Add, Review, Place, Send, cart count |
| `success` / `veg`        | `#15803D`                         | veg mark, Open, Delivered, reached timeline steps              |
| `destructive` / `nonveg` | `#B91C1C` / brown-red             | blocked dish, allergen, errors, Cancel order                   |
| `warning` / `egg`        | `#B45309`                         | over budget, over ₹2,000, in-progress order status             |
| neutral grey             |                                   | Closed, Cancelled                                              |

Dark mode swaps the same tokens (toggle in the header; `next-themes`, class strategy). Nothing uses a raw Tailwind colour such as `orange-600` outside `components/ui`.

## Type, space, shape

- **Headings:** Newsreader (serif), weight 500, tight tracking. **Body:** Geist 14–16 px.
- **Numbers:** every price, total, ETA, rating and time uses `.num` (tabular figures), so columns line up. Money is `₹1,234` or `₹1,234.50`, never one decimal.
- **Spacing:** Tailwind's 4 px scale. Rows are 14–16 px vertical padding, so lists stay dense and scannable.
- **Shape:** one radius (`0.5rem`; panels `xl`). Lists are one bordered card with hairline dividers, not floating cards. No shadows, except the overlay and sheet that shadcn needs.
- **Icons:** lucide only, decorative ones `aria-hidden`. No emoji.

## Components

| Component                             | Rule                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `VegMark`                             | Indian square mark: green dot = veg, amber dot = egg, brown-red triangle = non-veg. Has an `aria-label`. |
| `OpenBadge`, `StatusBadge`            | A soft tinted pill; the colour follows the meaning table above.                                          |
| `EmptyState`                          | Says what happened and what to do next, with one action.                                                 |
| `ErrorState`                          | Shows the server's `message` (structured errors), with Try again where retrying makes sense.             |
| `ListSkeleton`                        | Shaped like the list being loaded. No spinners on lists.                                                 |
| `QuantityStepper`                     | −/+ with labelled buttons ("One more Masala Dosa"). The quantity is announced politely.                  |
| `ConfirmDialog`                       | Every destructive or cart-replacing action: cancel order, clear cart, replace cart.                      |
| Native `<select>` styled like `Input` | Instead of a custom listbox, because platform pickers work better on mobile and with screen readers.     |

## Safety UI (stays prominent)

- The profile line under the header always shows city, diet, allergens and budget. These are the rules the server enforces.
- Menus split dishes into **Available for you** and **Not for your profile**. Blocked dishes show the server's reasons ("Contains peanut") and have no Add button.
- Checkout is two steps. **Review order** gets the server preview (price held for 5 minutes, with a countdown). Each required acknowledgement is its own checkbox in an amber box. **Place order** stays disabled until all are ticked, and the reason is shown under it.
- A changed cart or an expired preview shows the server's message and a **Review again** button.
- Restaurant descriptions are untrusted data. They are rendered as plain text, in a quote labelled "From the restaurant".
- Genie keeps its "orders only after you see a preview and say yes" line, the tool trace and the acknowledgement notice.

## Accessibility

- Skip link, landmarks, one `h1` per page, labels on every input.
- Visible focus rings (`ring` = saffron), keyboard operable (radix).
- `aria-live` on search counts, order tracking and chat; `prefers-reduced-motion` respected.
- At 375 px nothing scrolls sideways (measured on every page). Navigation collapses into a sheet.

## Avoid

Gradients, glassmorphism, glow, emoji, stock imagery, marketing copy, colour used for decoration, more than one accent, custom selects, spinners on lists, and fake or placeholder data.
