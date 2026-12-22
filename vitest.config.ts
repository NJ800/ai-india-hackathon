import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    // Tests always use in-memory PGlite, never a real database.
    env: { DATABASE_URL: "", AUTH_SECRET: "", WEATHER_ENABLED: "false" },
    // PGlite boots per test file (WASM); give cold starts room.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
  },
});
