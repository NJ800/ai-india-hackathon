# TWIGGY identity (green)

## Concept: the reveal

A serving dome (cloche) with a gold spark that has taken a bite out of the lid, as if the magic is lifting it. Genie's whole job is the reveal: you describe a craving, and the right dish appears, checked against your diet, allergies and budget. No lamp, no genie character, no robot: the "genie" is only the spark, and the food is only the dome.

Chosen after testing six directions at 16–128 px on light, dark and forest backgrounds (`exploration-1-concepts.png`, `exploration-2-cloche.png`):

- steam swirl tangled into a sprout
- spoon wisp read as a drumstick
- a curl rising from the cloche read as a bomb fuse
- a plain cloche with a star on top was too literal ("room service")

**The spark in the lid** kept a unique silhouette and stayed legible at 16 px.

**Wordmark:** TWIGGY in Baloo 2 Bold (Ek Type, an Indian foundry; rounded, friendly, not a generic geometric sans), with wide tracking (+70 units) for a calm, premium cap line. Outlined to paths: no font needed.

## Colours

| Token       | Hex       | Role                                      |
| ----------- | --------- | ----------------------------------------- |
| Forest      | `#1E4A39` | Primary: mark and wordmark on light       |
| Forest deep | `#12352A` | Social and large backgrounds              |
| Mint        | `#7FD1AE` | Dome on dark; highlight on light          |
| Cream       | `#FFF8EC` | Wordmark on dark; dome on forest tiles    |
| Gold        | `#E6B23E` | The spark only: the single "magic" accent |

| Background                        | Use                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------- |
| Light (`#FAF7F2`, white)          | `logo-light.svg`: forest + mint highlight + gold spark                          |
| Dark mode (`#17131A`)             | `logo-dark.svg`: mint dome (highlight cut out) + gold spark + cream wordmark    |
| Forest or photo-free brand colour | `logo-mono.svg` in cream                                                        |
| One colour (print, stamps, UI)    | `logo-mono.svg` / `icon-mono.svg` (`currentColor`; highlight is a true cut-out) |

The gold spark is decorative. On light backgrounds it is lighter than the 3:1 contrast used for essential graphics; the forest dome carries recognition, so the mark still reads. Never use gold for text.

## Rules

- **Clear space:** the spark's width on every side.
- **Minimum size:** symbol 16 px (below 24 px on unknown backgrounds, use the tile favicon `src/app/icon.svg`); horizontal lockup 96 px wide; stacked 72 px wide.
- **Don't:** recolour outside the tables, swap the spark colour, add gradients, shadows or outlines, stretch, rotate, rebuild the wordmark in live text, or add a slogan inside the logo.

## Files

| File                                                            | Use                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `public/brand/logo.svg` (= `logo-light.svg`)                    | Primary lockup, light backgrounds                                     |
| `public/brand/logo-dark.svg`                                    | Dark mode                                                             |
| `public/brand/logo-mono.svg`                                    | One colour (`currentColor`)                                           |
| `public/brand/logo-stacked-light.svg`, `logo-stacked-dark.svg`  | Login, splash, social                                                 |
| `public/brand/icon-light.svg`, `icon-dark.svg`, `icon-mono.svg` | Symbol only, transparent                                              |
| `public/brand/app-icon.svg`, `app-icon-light.svg`               | Square app icon (forest / cream tile)                                 |
| `src/app/icon.svg`                                              | Favicon (Next.js convention), tile so it reads on light and dark tabs |
| `src/app/apple-icon.png`                                        | 180 px Apple touch icon                                               |
| `public/icons/icon-192.png`, `icon-512.png`, `maskable-512.png` | PWA manifest icons (maskable: mark inside the 80% safe zone)          |
| `src/app/opengraph-image.png`                                   | 1200×630 social preview                                               |
| `public/brand/png/*`                                            | 512 and 1024 px exports                                               |
| `final-sheet.png`                                               | Everything on one sheet                                               |

## Dark mode in the app

- **Nav:** swap by theme, e.g. two `<img>` tags toggled with your `.dark` class, or a `<picture>` with `prefers-color-scheme` if the theme follows the system:
  ```tsx
  <Link href="/" aria-label="Twiggy home" className="logo">
    <img src="/brand/logo-light.svg" alt="" className="dark:hidden h-7 w-auto" />
    <img src="/brand/logo-dark.svg" alt="" className="hidden dark:block h-7 w-auto" />
    <span className="sr-only">Twiggy</span>
  </Link>
  ```
- **Favicon / PWA:** the forest tile works in both browser themes. `manifest.ts`: `theme_color: "#1E4A39"`, `background_color: "#FAF7F2"`, icons 192/512 (any) + maskable-512.
- **README:** `<picture><source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.svg"><img src="public/brand/logo-light.svg" alt="Twiggy" height="48"></picture>`

Fonts: Baloo 2 is under the SIL Open Font License; outlining it into a logo is permitted.
