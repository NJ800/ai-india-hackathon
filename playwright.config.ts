import { defineConfig, devices } from "@playwright/test";

// Own port and own PGlite directory, so the browser tests never touch the data of
// a `pnpm dev` you may have running on :3000.
const PORT = Number(process.env.PORT ?? 3100);
const baseURL = process.env.BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // One `next dev` server with a single-connection PGlite serves every browser. More than a
  // few parallel workers queue requests behind cold route compiles and trip the 5 s asserts.
  workers: 3,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  // CI runners can be several times slower on a cold `next dev`; the asserts are the same.
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Start the app unless BASE_URL points at an already-running deployment.
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `pnpm db:seed && pnpm demo:account && pnpm exec next dev --port ${PORT}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: {
          DATABASE_URL: "",
          PGLITE_DIR: ".pglite-browser",
          // Deterministic scripted model: drives the real tools without an API key.
          LLM_PROVIDER: "script",
          // 5×: accepted after 4 s, preparing after 12 s (the cancel window).
          SIM_SPEED: "5",
          // No network weather: suggestions use time of day only, so tests are stable.
          WEATHER_ENABLED: "false",
          // Every test signs up a fresh user; the suite does more than 10 a minute.
          SIGNUP_RATE_PER_MIN: "200",
          // Online payment off, even if .env has Razorpay test keys (payments.spec mocks it).
          RAZORPAY_KEY_ID: "",
          RAZORPAY_KEY_SECRET: "",
          RAZORPAY_WEBHOOK_SECRET: "",
        },
      },
});
