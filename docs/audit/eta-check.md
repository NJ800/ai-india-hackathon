# ETA hand check (final audit, 23 Dec 2026)

Formula (`src/server/services/eta.ts`): ETA = ceil(prep + distance / 20 km/h × 60 + 5 min pickup buffer).
Distance is haversine (R = 6371 km) from the user's location (here the Bengaluru centroid) to the restaurant.

| Input | Value |
|---|---|
| User | Bengaluru centroid 12.968, 77.5871 (eval token, no coordinates) |
| Restaurant | R001 Chaat Hub 1, 13.04221, 77.61355 |
| Dish | D0001 Mysore Masala Dosa, prep 10 min |

By hand:
- north: 0.07421° × 111.19 km/° ≈ 8.25 km; east: 0.02645° × cos 13.0° × 111.19 ≈ 2.87 km
- distance ≈ √(8.25² + 2.87²) ≈ 8.74 km (exact haversine: 8.735 km)
- travel = 8.735 / 20 × 60 + 5 = 31.2 min; ETA = 10 + 31.2 = 41.2 → **42 min**

Production (`get_menu`, `preview_order`, `place_order` over MCP):

| Source | Value |
|---|---|
| `get_menu` R001 | distance_km 8.7, D0001 eta_min 42 |
| `preview_order` | eta_min 42, total ₹380.15 (₹343 + ₹20 delivery + 5% GST ₹17.15) |
| `place_order` | placed_at 18:16:51.850Z, expected_delivery_at 18:58:51.850Z (= +42 min) |

Result: PASS. The hand calculation, the menu, the preview and the order agree.
