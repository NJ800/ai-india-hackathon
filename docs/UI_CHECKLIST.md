# UI acceptance checklist

Every page, API call and user action the web UI must support. **B** = covered by a Playwright spec in `tests/browser/`; **M** = checked by hand in the Playwright MCP walkthrough (screenshots in `docs/screenshots/`).

## Pages

| Page                   | What it does                                                                       | API                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `/login`               | Sign in; create an account with diet, allergens, city and budget                   | `POST /api/auth/login`, `POST /api/auth/signup`                                       |
| `/` Restaurants        | Search, cuisine, max dish price, max ETA, open now; closed restaurants listed last | `GET /api/restaurants`                                                                |
| `/restaurants/[id]`    | Menu split into allowed and blocked; add and change quantity; replace-cart dialog  | `GET /api/restaurants/[id]/menu`, `POST /api/cart`, `PATCH /api/cart`                 |
| `/cart`                | Quantities, totals, warnings, clear; review, acknowledgements, place               | `GET/PATCH/DELETE /api/cart`, `POST /api/orders/preview`, `POST /api/orders`          |
| `/orders`              | History list                                                                       | `GET /api/orders/history`                                                             |
| `/orders/[id]`         | Live timeline (Server-Sent Events; 3 s polling as fallback), receipt, cancel       | `GET /api/orders/[id]`, `GET /api/orders/[id]/events`, `POST /api/orders/[id]/cancel` |
| `/genie`               | Chat, tool trace, ack notice, gate, live cart, order card, "your usual"            | `POST /api/chat`, `GET /api/cart`, `GET /api/orders/usual`, order routes              |
| `/group/[token]`       | Group order: guests add their own items; the host reviews and places               | routes under `/api/groups`                                                            |
| `/evals`               | Latest eval run: pass rate, per-intent results, cost and tokens per fallback link  | none (built from `evals/results/`)                                                    |
| `/credits`, `/offline` | Photo credits; offline page for the installed app                                  | none                                                                                  |
| Shell (all signed in)  | Nav, cart count, profile line, profile sheet (edit, sign out), theme toggle        | `PUT /api/me`, `POST /api/auth/logout`                                                |

## Actions

| #   | Action                                                                                     | Check                                  |
| --- | ------------------------------------------------------------------------------------------ | -------------------------------------- |
| 1   | Signed-out visit to any signed-in page redirects to `/login`                               | B                                      |
| 2   | Sign up with an allergen (real checkbox) and budget                                        | B                                      |
| 3   | Sign in                                                                                    | M                                      |
| 4   | Restaurants list loads; closed restaurant shows Closed, listed last                        | B                                      |
| 5   | Filters change the list; empty result shows Clear filters                                  | M                                      |
| 6   | Menu shows a blocked dish with "Contains peanut" and no Add                                | B                                      |
| 7   | Add a dish; nav cart count updates                                                         | B                                      |
| 8   | Change quantity with the stepper (menu and cart); 0 removes                                | B / M                                  |
| 9   | Dish from another restaurant opens the replace dialog; keep or replace                     | B / M                                  |
| 10  | Review order shows the preview and the held-price countdown                                | B                                      |
| 11  | Over budget and over ₹2,000: two checkboxes; Place disabled until both ticked              | B                                      |
| 12  | Place order goes to the order page; cart empties                                           | B                                      |
| 13  | Cart changed or preview expired: message plus Review again                                 | M (server rule tested in unit and e2e) |
| 14  | Order page updates live (SSE, polling fallback); cancel through the dialog shows Cancelled | B                                      |
| 15  | Orders history lists the order and its status                                              | B                                      |
| 16  | Clear cart through the confirm dialog                                                      | M                                      |
| 17  | Genie: trace, DIET_CONFLICT, live cart, preview ack notice, double yes, tracking card      | B (scripted model)                     |
| 18  | Genie: place without a shown preview is refused                                            | B                                      |
| 19  | Profile sheet: edit and save (line updates); sign out                                      | M                                      |
| 20  | Dark mode toggle                                                                           | M                                      |
| 21  | 375 px: no horizontal scroll on any page; nav sheet works                                  | M (measured)                           |
