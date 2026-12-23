/**
 * The public demo account named on /login and in the README, so a reviewer can
 * try Twiggy without signing up. Demo data only: it can place test orders and
 * nothing else. `pnpm demo:account` creates it, or resets its profile.
 */
export const DEMO_ACCOUNT = {
  email: "demo@twiggy-genie.app",
  password: "genie-demo-2026",
  profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
} as const;
