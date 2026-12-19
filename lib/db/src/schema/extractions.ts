import {
  pgTable,
  text,
  integer,
  timestamp,
  json,
  jsonb,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { apiKeysTable } from "./apiKeys";

export const extractionsTable = pgTable(
  "extractions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    apiKeyId: text("api_key_id").references(() => apiKeysTable.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(), // 'api' | 'playground'
    status: text("status").notNull(), // 'success' | 'error'
    filename: text("filename"),
    documentType: text("document_type"),
    pages: integer("pages").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    // What the model run cost, even when nothing was billed for it yet. A
    // queued review item has costCents 0 until approval, and the review
    // premium is a multiple of this figure.
    modelCostCents: integer("model_cost_cents").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    // json, not jsonb: jsonb re-sorts object keys, and people read these
    // documents field by field in the order the model or reviewer wrote them.
    schemaJson: json("schema_json"),
    resultJson: json("result_json"),
    // Schema-guarantee layer:
    //   true  = result validated against user JSON Schema (with at most one auto-retry)
    //   false = retry exhausted, result returned with validation errors
    //   null  = no schema, or shorthand (not a JSON Schema), so no validation ran
    schemaValid: boolean("schema_valid"),
    validationErrors: jsonb("validation_errors"), // string[] | null
    retryCount: integer("retry_count").notNull().default(0),
    // HITL review queue (Sprint 7). When the API key opts in to
    // `reviewRoutingEnabled` and a result fails schema validation, the
    // extraction lands in the queue for a human reviewer to fix instead of
    // being returned as an error. State machine:
    //   null         → not in the queue (default for every other extraction)
    //   pending      → schema-failed, awaiting a reviewer
    //   in_progress  → claimed by `reviewClaimedBy` until the 30-min lock expires
    //   approved     → corrected payload available in `correctedData`; billing happened
    //   rejected     → reviewer judged the PDF unparseable; never billed
    reviewStatus: text("review_status"),
    reviewClaimedBy: text("review_claimed_by"),
    reviewClaimedAt: timestamp("review_claimed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    correctedData: json("corrected_data"),
    reviewNote: text("review_note"),
    reviewPremiumCents: integer("review_premium_cents").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    userIdx: index("extractions_user_idx").on(table.userId),
    createdIdx: index("extractions_created_idx").on(table.createdAt),
    // Partial-ish index on the queue. We always filter by reviewStatus when
    // pulling the queue, and the column is null for the overwhelming
    // majority of rows, so this index stays tiny.
    reviewStatusIdx: index("extractions_review_status_idx").on(
      table.reviewStatus,
    ),
  }),
);

export type Extraction = typeof extractionsTable.$inferSelect;
