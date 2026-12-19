import {
  pgTable,
  text,
  boolean,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const webhookEndpointsTable = pgTable(
  "webhook_endpoints",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description"),
    secret: text("secret").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    eventTypes: text("event_types").array().notNull().default([
      "extraction.completed",
    ]),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastDeliveredAt: timestamp("last_delivered_at", { withTimezone: true }),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => ({
    userIdx: index("webhook_endpoints_user_idx").on(table.userId),
  }),
);

export type WebhookEndpoint = typeof webhookEndpointsTable.$inferSelect;

export const webhookDeliveriesTable = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => webhookEndpointsTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    // Frozen JSON-serialized payload sent over the wire (kept as text so
    // we can re-sign byte-for-byte on retries / replays).
    payload: text("payload").notNull(),
    // 'pending' | 'success' | 'failed' (waiting for retry) | 'dead'
    status: text("status").notNull().default("pending"),
    attempt: integer("attempt").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastResponseCode: integer("last_response_code"),
    lastResponseBody: text("last_response_body"),
    lastError: text("last_error"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    endpointIdx: index("webhook_deliveries_endpoint_idx").on(table.endpointId),
    userIdx: index("webhook_deliveries_user_idx").on(table.userId),
    // Worker picks rows by (status, nextAttemptAt) — keeps the scan tiny.
    statusNextIdx: index("webhook_deliveries_status_next_idx").on(
      table.status,
      table.nextAttemptAt,
    ),
  }),
);

export type WebhookDelivery = typeof webhookDeliveriesTable.$inferSelect;
