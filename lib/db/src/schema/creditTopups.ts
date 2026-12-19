import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

export const creditTopupsTable = pgTable("credit_topups", {
  stripeSessionId: text("stripe_session_id").primaryKey(),
  userId: text("user_id").notNull(),
  creditCents: integer("credit_cents").notNull(),
  amountPaidCents: integer("amount_paid_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type CreditTopup = typeof creditTopupsTable.$inferSelect;
