import { pgTable, text, integer, timestamp, boolean } from "drizzle-orm/pg-core";

export const usersTable = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  name: text("name"),
  stripeCustomerId: text("stripe_customer_id"),
  creditCents: integer("credit_cents").notNull().default(100),
  lowCreditThresholdCents: integer("low_credit_threshold_cents")
    .notNull()
    .default(500),
  autoTopupEnabled: boolean("auto_topup_enabled").notNull().default(false),
  autoTopupPackPriceId: text("auto_topup_pack_price_id"),
  defaultPaymentMethodId: text("default_payment_method_id"),
  autoTopupAttemptId: text("auto_topup_attempt_id"),
  autoTopupAttemptAt: timestamp("auto_topup_attempt_at", {
    withTimezone: true,
  }),
  // When set in the future, extractions for this user are not metered against
  // their credit balance (admin-granted free period via promo code or direct
  // grant). NULL means normal billing.
  freeUntil: timestamp("free_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type User = typeof usersTable.$inferSelect;
