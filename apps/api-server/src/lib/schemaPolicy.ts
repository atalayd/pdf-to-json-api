import { and, eq, gte, sql, isNull, or } from "drizzle-orm";
import { db, extractionsTable } from "@workspace/db";

/**
 * Schema-Guarantee Billing Policy
 *
 * Marketing promise: "We don't bill failed validations."
 * Reality: that promise is exploitable — a bad actor could craft impossible
 * schemas to obtain unlimited free LLM extractions, capped only by rate
 * limits. We honour the promise for honest usage by giving every API key
 * (or, for the playground, every user) a generous DAILY quota of free
 * validation failures. Beyond the quota, validation-failed extractions are
 * billed at the actual computed cost — preserving COGS protection while
 * keeping the customer-facing guarantee for normal use.
 *
 * Numbers are deliberately generous: a real customer integrating against
 * a stable schema will essentially never hit the quota; an abuser will hit
 * it within minutes.
 */

export const DAILY_FREE_VALIDATION_FAILS = 25;

export function startOfUtcDay(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export interface BillingPolicyResult {
  /** True if the caller should be billed costCents anyway. */
  shouldBill: boolean;
  /** Daily failed-validation count BEFORE this extraction (0 if first of the day). */
  dailyFailures: number;
  /** Set when shouldBill flipped to true because the quota was exceeded. */
  reason: "fail_quota_exceeded" | null;
}

/**
 * Decide whether a validation-failed extraction should still be billed.
 * Pre-condition: caller has already determined schemaValid === false.
 *
 * Counts prior `schema_valid = false` extractions in the current UTC day,
 * scoped to the API key when one is present (per-key quota), otherwise to
 * the user (playground quota).
 */
export async function decideFailedValidationBilling(args: {
  userId: string;
  apiKeyId: string | null;
}): Promise<BillingPolicyResult> {
  const dayStart = startOfUtcDay();
  const scopeFilter = args.apiKeyId
    ? eq(extractionsTable.apiKeyId, args.apiKeyId)
    : and(
        eq(extractionsTable.userId, args.userId),
        isNull(extractionsTable.apiKeyId),
      );

  const [row] = await db
    .select({ n: sql<number>`coalesce(count(*), 0)::int` })
    .from(extractionsTable)
    .where(
      and(
        eq(extractionsTable.schemaValid, false),
        gte(extractionsTable.createdAt, dayStart),
        scopeFilter,
      ),
    );

  const dailyFailures = row?.n ?? 0;
  const overQuota = dailyFailures >= DAILY_FREE_VALIDATION_FAILS;
  return {
    shouldBill: overQuota,
    dailyFailures,
    reason: overQuota ? "fail_quota_exceeded" : null,
  };
}
