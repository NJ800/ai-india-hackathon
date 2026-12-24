# Design brief v2

Status: **proposal, waiting for approval.** No product code has changed.
See it: open `preview.html`. Photos: `contact-sheet.html` (needs a connection) or `contact-sheet.jpg`. Research: `RESEARCH.md`.

## 1. What is wrong today, ranked by impact

From `before/` (login, home, menu, cart, Genie, tracking and evals; 1440 and 390 px; light and dark).

| #   | Problem                                                                                                                                                                | Evidence                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 1   | **The photo contradicts the diet.** The Biryani photo is titled _Shrimp Biriyani_ and shows an egg. Vegetarian users see it on the Biryani button and on Biryani cards | `docs/IMAGE_CREDITS.md`, `home-*`        |
| 2   | **Eight photos cover 120 restaurants.** "All restaurants" shows the same North Indian picture five times                                                               | `home-desktop-light`                     |
| 3   | **Names fight photos.** "Biryani Express 31" shows gulab jamun while the text says rasmalai                                                                            | `home-*`, Top rated                      |
| 4   | **The menu has no food in it.** 22 near-identical text boxes under one stretched banner                                                                                | `menu-*`                                 |
| 5   | **The fourth rail card is cut off,** with its Open badge clipped                                                                                                       | `home-desktop-*`                         |
| 6   | **Adding a dish has weak feedback:** a toast and a number change                                                                                                       | menu, cart                               |
| 7   | **Tracking and cart are mostly empty.** Placing an order, the best moment in the app, looks like any other message                                                     | `tracking-*`, `cart-*`, `genie-placed-*` |
| 8   | **Mobile home spends two screens on controls** before the first restaurant: two-line profile strip, tall hero, three rows of filters                                   | `home-mobile-*`                          |
| 9   | **The hero is dark and grey** in both themes                                                                                                                           | `home-*`                                 |

The before set comes from the same commit run locally with the scripted test model, because the cloud workspace cannot reach vercel.app. Home was also checked on the live site. The raw JSON in the Genie shots is that test model's wording, not a production bug.

## 2. Direction: turmeric, tamarind and a kolam

The hero is a turmeric field with a kolam, the dot-and-loop pattern drawn on doorsteps across South India, and a real thali cropped by its edge. Everything below it is quieter: plain cards, large photos, tinted bands.

### Colour

Every v1 token keeps its value and its job. **Brinjal means you act. Peacock means Genie is working.** The new accents are decoration only: never on a button, a status or a diet mark.

| New token           | Light                 | Dark                  | Use                               |
| ------------------- | --------------------- | --------------------- | --------------------------------- |
| `turmeric`          | `#F7BD3B`             | same                  | Route pins, celebration           |
| `saffron`           | `#EF9A2E`             | same                  | Quote rule, celebration           |
| `chilli`            | `#C8402A`             | same                  | Scooter, celebration              |
| `mint`              | `#57B894`             | same                  | Celebration                       |
| `turmeric-soft`     | `#FFEFC4`             | `#3A2B10`             | "Under ₹200" band, menu header    |
| `saffron-soft`      | `#FFE3BD`             | `#40270F`             | Cuisine icons                     |
| `chilli-soft`       | `#FBDFD6`             | `#41201A`             | Cuisine icons                     |
| `mint-soft`         | `#D9F0E5`             | `#16322A`             | "Fastest" band, Genie header, map |
| `hero-a` → `hero-b` | `#FBCB55` → `#F4A637` | `#6B2A18` → `#3D1512` | Hero gradient                     |
| `hero-ink`          | `#2B120D`             | `#FFECCB`             | Text on the hero                  |

Lowest contrast among the new text pairs, computed with the WCAG 2 formula (AA needs 4.5):

| Pair                                   | Light | Dark  |
| -------------------------------------- | ----- | ----- |
| Hero ink on either end of the gradient | 8.67  | 9.20  |
| Text on any soft band                  | 13.51 | 12.04 |
| Secondary text on any soft band        | 5.53  | 6.10  |

These pairs will be added to `src/app/contrast.test.ts`. The kolam fades to a quarter strength behind text.

### Type

Anek Latin and Geist stay. Hero 42–80 px at weight 750; section titles 28–40 px at 700 (today 20–28 px).
The hero keeps the exact words "What are you craving in {city}?" because browser tests look for them.

### Layout

- **Restaurant card:** 4:3 photo. Rating on a frosted chip, dish name, diet mark and price on another. Restaurant name and minutes below.
- **Rails:** four whole cards on desktop. On mobile, one card and a clear peek of the next.
- **Cuisines:** one row of icon chips replaces both the photo circles and the cuisine dropdown.
- **Menu:** the banner becomes a tinted header with one labelled photo; every available dish gets its photo. **Blocked dishes get no photo**, so they stay calm and are not advertised.
- **Tracking:** a drawn route on top. It says it is a drawing, not a live map.

The preview leaves out the other filters, the full restaurant grid, "Your usual", "Why this dish", group orders, voice and payments. They all stay in the app.

## 3. Photos

- **46 of 46 dishes have a licensed photo;** 34 also have a second one. The restaurant pool has 39.
- All are from Wikimedia Commons under CC0, CC BY or CC BY-SA. Title, author, licence and restrictions were read from the Commons API on 24 Dec 2026, and none carried a deletion or copyright-problem tag. Each photo was also checked by eye for faces, signs and packaging.
- `data/images/manifest.json` holds the source, author, licence, date and SHA-1 prefix. **The files themselves are not downloaded yet.**
- Unsplash and Pexels were not used: Commons covered every dish and gives machine-readable credits.

**Rejected after checking:** a "grilled chicken" that is grilled pork, the shrimp biryani, a biryani plate with prawns, and a kathi roll that is paneer. One pool photo was dropped because "public domain" is not on your licence list, which is why the pool is 39.

**Three near matches need your call** (outlined on the contact sheet). Your rule says a photo must show the named dish, so these get an illustrated placeholder unless you accept them:

| Dish               | What the photo shows                            |
| ------------------ | ----------------------------------------------- |
| Paneer Biryani     | Paneer pulao                                    |
| Millet Khichdi     | Kodo millet pongal, a close cousin              |
| Paneer Tikka Salad | Paneer tikka with tomato, more tikka than salad |

Also worth knowing: the Veg Manchurian photo is gobi (cauliflower) manchurian, and the Grilled Chicken Bowl photo is a grilled chicken Caesar salad.

### Dish photo or cuisine photo on a restaurant card?

**The featured dish.** The card already names that dish, so the photo proves the text. A cuisine photo would bring back problem 3.

Picking order, left to right in each row:

1. The featured dish's photo.
2. If it is already in this row, the dish's second photo.
3. If that is used too, a pool photo for the cuisine, starting at a hash of the restaurant id, **with the same diet mark or stricter.** A vegetarian never gets a meat photo.
4. If nothing is left, the illustrated placeholder.

One trade-off: your brief asks both that a restaurant always has the same photo and that a row never repeats one. These can clash when two cards feature the same dish. The row rule wins, so a restaurant can show a different photo in another row.

Files: WebP at 1200 and 640 px, quality about 78, metadata stripped, blur placeholder in the manifest.

## 4. Motion

| Moment                    | What happens                                                                 | Time               |
| ------------------------- | ---------------------------------------------------------------------------- | ------------------ |
| Section scrolls into view | Cards rise 14 px and fade in, 40 ms apart, once                              | 320 ms             |
| Card hover / press        | Lift, shadow, photo to 1.03 / scale to .98                                   | 250 ms             |
| Cuisine chip              | The pill slides to the new choice                                            | 300 ms             |
| Add to cart               | The photo flies to the cart, the badge pops, Genie's cart panel flashes once | 480 / 280 / 900 ms |
| Quantity                  | The number rolls in the direction of the change                              | 200 ms             |
| Genie thinking            | The twig, plus a shimmer on the label                                        | While working      |
| Confirm card              | Photo and title scale in; a ring empties with the timer                      | 260 ms             |
| Order placed              | Tick draws, one burst of spice shapes                                        | 380 ms / 1.1 s     |
| Tracking                  | Line fills; the scooter moves to where elapsed time puts it, then rests      | 600 ms / 1.8 s     |
| Home → menu               | The card photo becomes the menu photo                                        | 360 ms             |
| Loading                   | Card-shaped skeletons                                                        | While loading      |

**One change from your table:** the confirm card does not scale as a whole. Your rules also say never to animate something the person is about to tap. Prices, allergens, the total and both buttons are still from the first frame; only the photo and title move.

**Never animated:** prices, totals, allergens, warnings, the over-budget and ₹2,000 steps. An order that needs two confirmations gets no burst until it is placed.

**Reduced motion:** state changes only. Measured in the preview: zero running animations and zero particles.

### Motion library: a decision for you

Your brief asks for Motion (`motion` 15.0.3, MIT, supports React 19). Measured here with esbuild, minified and gzipped:

| Option                                                        | JavaScript added |
| ------------------------------------------------------------- | ---------------- |
| `LazyMotion` + `m` + `AnimatePresence`, first load            | 10.0 KB          |
| `domMax` features, loaded later (needed for the sliding pill) | 52.5 KB          |
| Browser animation APIs, CSS and React's `ViewTransition`      | 0 KB             |

**Recommended: no library.** The preview already does every row above without one, and it protects the Lighthouse target of 90. Choose Motion if you expect gestures or exit animations later.

GSAP, Lottie and Rive are not needed.

## 5. Risks

| Risk                                                       | Handling                                                                                                                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests rely on `data-testid`, headings and button names     | All kept. `DietMark`, `DishRow` and `CartSummary` from your list are not in the code: the diet mark is `VegMark`, and rows and summaries are written inline. Extract the two shared ones first, with no visual change |
| 80 dish photos slow the menu down                          | Lazy loading, `sizes`, fixed dimensions; one photo per base dish is shared by its variants                                                                                                                            |
| "Dish photo" is read as "this kitchen's dish"              | Keep "Photos are illustrative" and link `/credits` from the footer                                                                                                                                                    |
| Nuts visible in a photo of a dish with no listed allergens | Allergen text stays beside the name. The nuttier alternatives for gulab jamun and jeera rice are only second photos                                                                                                   |
| CC BY-SA needs credit and a note of changes                | `/credits` lists every photo and says "cropped and resized"                                                                                                                                                           |

## 6. Build order after approval

Images and manifest → tokens → home and cards → menu → Genie → tracking → page transitions. One commit each, with screenshots. Then the full §5 verification from your brief.

## 7. Decisions needed

1. The look: turmeric hero, kolam, tinted bands. Go, or change what?
2. The three near-match photos: accept, or use placeholders?
3. Motion library, or browser APIs?
