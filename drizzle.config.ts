import { defineConfig } from "drizzle-kit";

// Only used by `pnpm db:generate` (SQL generation needs no connection).
// Migrations are applied by scripts/db-migrate.ts for both Neon and PGlite.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
