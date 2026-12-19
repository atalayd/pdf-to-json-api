import { pgTable, text, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { extractionsTable } from "./extractions";

// Append-only audit trail for one extraction: every model attempt, every
// schema check, the routing decision and every reviewer action. Rows are
// never updated or deleted by the application.
export const extractionEventsTable = pgTable(
  "extraction_events",
  {
    id: text("id").primaryKey(),
    extractionId: text("extraction_id")
      .notNull()
      .references(() => extractionsTable.id, { onDelete: "cascade" }),
    // received | attempt | validated | routed_to_review | completed | failed
    // | review_claimed | review_released | review_approved | review_rejected
    step: text("step").notNull(),
    // "system" for the pipeline, otherwise the user id of the reviewer.
    actor: text("actor").notNull(),
    actorLabel: text("actor_label"),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    extractionIdx: index("extraction_events_extraction_idx").on(
      table.extractionId,
      table.createdAt,
    ),
  }),
);

export type ExtractionEvent = typeof extractionEventsTable.$inferSelect;
