import {
  pgTable,
  text,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const usageEventsTable = pgTable(
  "usage_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    apiKeyId: text("api_key_id"),
    extractionId: text("extraction_id").notNull(),
    source: text("source").notNull(),
    costCents: integer("cost_cents").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    pages: integer("pages").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("usage_events_user_created_idx").on(t.userId, t.createdAt),
    index("usage_events_key_created_idx").on(t.apiKeyId, t.createdAt),
  ],
);

export type UsageEvent = typeof usageEventsTable.$inferSelect;
