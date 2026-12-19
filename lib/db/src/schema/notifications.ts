import {
  pgTable,
  text,
  timestamp,
  index,
  integer,
} from "drizzle-orm/pg-core";

export const notificationsTable = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(), // 'auto_topup_success' | 'auto_topup_failed' | 'low_credit'
    title: text("title").notNull(),
    message: text("message").notNull(),
    creditCents: integer("credit_cents"),
    amountCents: integer("amount_cents"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [index("notifications_user_created_idx").on(t.userId, t.createdAt)],
);

export type Notification = typeof notificationsTable.$inferSelect;
