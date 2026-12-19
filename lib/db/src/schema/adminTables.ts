import {
  pgTable,
  text,
  integer,
  timestamp,
  boolean,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Per-user feature flag overrides. Flag names are managed in app code
// (`lib/featureFlags.ts` on the api-server). Presence of a row means the
// flag is set for that user; absence means "use default".
export const userFeatureFlagsTable = pgTable(
  "user_feature_flags",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    flagName: text("flag_name").notNull(),
    enabled: boolean("enabled").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.flagName] }),
    userIdx: index("user_feature_flags_user_idx").on(t.userId),
  }),
);

export type UserFeatureFlag = typeof userFeatureFlagsTable.$inferSelect;

// Promo codes — admin-issued codes that, when redeemed by a user, grant
// either a one-time credit top-up (`kind='credit'`, value=cents) or a
// free-billing period (`kind='free_days'`, value=days).
export const promoCodesTable = pgTable(
  "promo_codes",
  {
    code: text("code").primaryKey(),
    description: text("description"),
    kind: text("kind").notNull(), // 'credit' | 'free_days'
    value: integer("value").notNull(), // cents (credit) or days (free_days)
    maxRedemptions: integer("max_redemptions"), // null = unlimited
    redemptionsCount: integer("redemptions_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export type PromoCode = typeof promoCodesTable.$inferSelect;

export const promoRedemptionsTable = pgTable(
  "promo_redemptions",
  {
    id: text("id").primaryKey(),
    code: text("code")
      .notNull()
      .references(() => promoCodesTable.code, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    // Unique constraint prevents double-redemption under concurrency.
    codeUserUnique: uniqueIndex("promo_redemptions_code_user_unique").on(
      t.code,
      t.userId,
    ),
    userIdx: index("promo_redemptions_user_idx").on(t.userId),
  }),
);

export type PromoRedemption = typeof promoRedemptionsTable.$inferSelect;

// Append-only log of admin actions for accountability.
export const adminAuditLogTable = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdIdx: index("admin_audit_log_created_idx").on(t.createdAt),
    actorIdx: index("admin_audit_log_actor_idx").on(t.actorUserId),
  }),
);

export type AdminAuditLogRow = typeof adminAuditLogTable.$inferSelect;
