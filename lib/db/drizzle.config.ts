import { defineConfig } from "drizzle-kit";

// `pnpm --filter @workspace/db run generate` writes a new SQL migration after a
// schema change. The server applies migrations on start, for both Postgres and
// the embedded database, so there is no separate push step.
export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
});
