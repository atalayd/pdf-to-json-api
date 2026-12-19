import {
  pgTable,
  text,
  integer,
  timestamp,
  index,
  boolean,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const apiKeysTable = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    lastFour: text("last_four").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    rateLimitPerMin: integer("rate_limit_per_min").notNull().default(60),
    monthlyCap: integer("monthly_cap"),
    // HITL opt-in (Sprint 7). When true, extractions on this key that fail
    // schema validation are routed to the human-review queue and not
    // returned synchronously. Customer is billed `costCents *
    // reviewPremiumMultiplier` only on reviewer approval.
    reviewRoutingEnabled: boolean("review_routing_enabled")
      .notNull()
      .default(false),
    reviewPremiumMultiplier: integer("review_premium_multiplier")
      .notNull()
      .default(5),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => ({
    userIdx: index("api_keys_user_idx").on(table.userId),
    hashIdx: index("api_keys_hash_idx").on(table.keyHash),
  }),
);

export type ApiKey = typeof apiKeysTable.$inferSelect;
