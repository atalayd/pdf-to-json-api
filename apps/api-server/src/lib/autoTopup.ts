import { and, eq, isNull, lt, or, sql as dsql } from "drizzle-orm";
import {
  db,
  usersTable,
  creditTopupsTable,
  notificationsTable,
} from "@workspace/db";
import { billingEnabled, getStripe } from "./stripeClient";
import { newId } from "./apiKey";
import { logger } from "./logger";
import { creditCentsForPrice } from "./stripeCredits";

// How long an in-flight auto-topup attempt holds its lease before another
// concurrent caller is allowed to retry. Must be long enough to outlast a
// normal Stripe API round-trip but short enough to recover from a crash.
const ATTEMPT_LEASE_MS = 2 * 60 * 1000;

export interface AutoTopupResult {
  attempted: boolean;
  succeeded: boolean;
  creditCents: number;
  amountCents: number;
  reason: string | null;
}

async function insertNotification(args: {
  userId: string;
  kind: "auto_topup_success" | "auto_topup_failed";
  title: string;
  message: string;
  creditCents?: number | null;
  amountCents?: number | null;
}): Promise<void> {
  await db.insert(notificationsTable).values({
    id: newId("ntf"),
    userId: args.userId,
    kind: args.kind,
    title: args.title,
    message: args.message,
    creditCents: args.creditCents ?? null,
    amountCents: args.amountCents ?? null,
  });
}

interface PriceInfo {
  unitAmountCents: number;
  creditCents: number;
  currency: string;
}

async function lookupPrice(priceId: string): Promise<PriceInfo | null> {
  const stripe = getStripe();
  try {
    const price = await stripe.prices.retrieve(priceId, {
      expand: ["product"],
    });
    if (!price.unit_amount || price.unit_amount <= 0) return null;
    return {
      unitAmountCents: price.unit_amount,
      creditCents: creditCentsForPrice(price) ?? price.unit_amount,
      currency: price.currency,
    };
  } catch (err) {
    logger.warn({ err, priceId }, "auto-topup: price lookup failed");
    return null;
  }
}

/**
 * Attempt an off-session auto-topup charge for the user, only if all
 * preconditions are satisfied. Always emits a notification on attempt
 * (success or failure). Never throws — designed to be safely awaited
 * from request handlers.
 */
export async function attemptAutoTopupIfNeeded(
  userId: string,
): Promise<AutoTopupResult> {
  const skip = (reason: string): AutoTopupResult => ({
    attempted: false,
    succeeded: false,
    creditCents: 0,
    amountCents: 0,
    reason,
  });

  let user;
  try {
    [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
  } catch (err) {
    logger.error({ err, userId }, "auto-topup: failed to load user");
    return skip("user-load-failed");
  }
  if (!user) return skip("no-user");
  if (!billingEnabled()) return skip("billing-off");
  if (!user.autoTopupEnabled) return skip("disabled");
  if (user.creditCents >= user.lowCreditThresholdCents) {
    return skip("above-threshold");
  }
  if (!user.autoTopupPackPriceId) return skip("no-pack");
  if (!user.stripeCustomerId) return skip("no-customer");
  if (!user.defaultPaymentMethodId) return skip("no-payment-method");

  const price = await lookupPrice(user.autoTopupPackPriceId);
  if (!price) {
    await insertNotification({
      userId,
      kind: "auto_topup_failed",
      title: "Auto-topup failed",
      message:
        "We couldn't find your selected credit pack. Please choose another pack on the Billing page.",
    });
    return {
      attempted: true,
      succeeded: false,
      creditCents: 0,
      amountCents: 0,
      reason: "price-not-found",
    };
  }

  // Single-flight: acquire an exclusive lease for this user before talking
  // to Stripe. The lease is granted iff no other attempt is in flight (or
  // the prior lease has expired). If we can't acquire it, another caller
  // is already charging — bail out cleanly without a duplicate charge.
  const lease = await acquireAutoTopupLease(userId);
  if (!lease) return skip("in-progress");

  const stripe = getStripe();
  // Stable idempotency key tied to the lease attempt id (NOT wall clock),
  // so retries within a lease window dedupe at Stripe.
  const idempotencyKey = `auto-topup:${lease.attemptId}`;
  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount: price.unitAmountCents,
        currency: price.currency,
        customer: user.stripeCustomerId,
        payment_method: user.defaultPaymentMethodId,
        off_session: true,
        confirm: true,
        description: "PDF to JSON API auto top-up",
        metadata: {
          userId,
          priceId: user.autoTopupPackPriceId,
          kind: "auto_topup",
        },
      },
      { idempotencyKey },
    );

    if (intent.status !== "succeeded") {
      const reason = `payment-${intent.status}`;
      await insertNotification({
        userId,
        kind: "auto_topup_failed",
        title: "Auto-topup needs your attention",
        message: `Your card couldn't be charged automatically (status: ${intent.status}). Please open the Billing page to complete the purchase.`,
        amountCents: price.unitAmountCents,
      });
      return {
        attempted: true,
        succeeded: false,
        creditCents: 0,
        amountCents: price.unitAmountCents,
        reason,
      };
    }

    // Stripe has captured funds. From here, we MUST credit the user (or refund)
    // — never silently leave the user paid-but-not-credited.
    const sessionId = `pi:${intent.id}`;
    const credited = await applyCreditWithRetry({
      userId,
      sessionId,
      creditCents: price.creditCents,
      amountPaidCents: price.unitAmountCents,
    });

    if (!credited.ok) {
      // Best-effort recovery: refund the customer so funds and credits stay
      // consistent. Whether refund succeeds or not, surface a clearly labelled
      // failure notification with the PaymentIntent id for support.
      let refundedOk = false;
      try {
        await stripe.refunds.create(
          {
            payment_intent: intent.id,
            reason: "duplicate",
            metadata: { userId, kind: "auto_topup_db_failure" },
          },
          { idempotencyKey: `auto-topup-refund:${intent.id}` },
        );
        refundedOk = true;
      } catch (refundErr) {
        logger.error(
          { err: refundErr, userId, paymentIntentId: intent.id },
          "auto-topup: REFUND FAILED, manual reconciliation required",
        );
      }
      logger.error(
        {
          userId,
          paymentIntentId: intent.id,
          dbError: credited.error,
          refundedOk,
        },
        "auto-topup: charge succeeded but DB credit failed",
      );
      await insertNotification({
        userId,
        kind: "auto_topup_failed",
        title: "Auto-topup couldn't be applied",
        message: refundedOk
          ? `We charged ${formatUsd(price.unitAmountCents)} but couldn't apply credits, so we refunded the charge. Please try again or contact support (ref: ${intent.id}).`
          : `We charged ${formatUsd(price.unitAmountCents)} but couldn't apply credits. We're looking into it. Please contact support with reference ${intent.id}.`,
        amountCents: price.unitAmountCents,
      });
      return {
        attempted: true,
        succeeded: false,
        creditCents: 0,
        amountCents: price.unitAmountCents,
        reason: refundedOk ? "credit-failed-refunded" : "credit-failed-orphan",
      };
    }

    await insertNotification({
      userId,
      kind: "auto_topup_success",
      title: "Auto-topup successful",
      message: `Added ${formatUsd(price.creditCents)} in credits (${formatUsd(price.unitAmountCents)} charged).`,
      creditCents: price.creditCents,
      amountCents: price.unitAmountCents,
    }).catch((err) => {
      // Notification is purely informational — do not unwind the credit.
      logger.warn(
        { err, userId, paymentIntentId: intent.id },
        "auto-topup: success notification insert failed",
      );
    });

    return {
      attempted: true,
      succeeded: true,
      creditCents: price.creditCents,
      amountCents: price.unitAmountCents,
      reason: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err, userId }, "auto-topup: payment intent failed");
    await insertNotification({
      userId,
      kind: "auto_topup_failed",
      title: "Auto-topup failed",
      message: `Stripe rejected the charge: ${message.slice(0, 240)}. Please update your payment method on the Billing page.`,
      amountCents: price.unitAmountCents,
    }).catch(() => {});
    return {
      attempted: true,
      succeeded: false,
      creditCents: 0,
      amountCents: price.unitAmountCents,
      reason: "stripe-error",
    };
  } finally {
    await releaseAutoTopupLease(userId, lease.attemptId).catch((err) => {
      logger.warn(
        { err, userId, attemptId: lease.attemptId },
        "auto-topup: failed to release lease (will expire on its own)",
      );
    });
  }
}

/**
 * Try to acquire the per-user auto-topup lease via a single conditional
 * UPDATE. Returns the new attempt id on success, or null if another attempt
 * is already in flight and its lease has not yet expired.
 */
async function acquireAutoTopupLease(
  userId: string,
): Promise<{ attemptId: string } | null> {
  const attemptId = newId("attp");
  const now = new Date();
  const expiry = new Date(now.getTime() - ATTEMPT_LEASE_MS);
  try {
    const updated = await db
      .update(usersTable)
      .set({ autoTopupAttemptId: attemptId, autoTopupAttemptAt: now })
      .where(
        and(
          eq(usersTable.id, userId),
          or(
            isNull(usersTable.autoTopupAttemptAt),
            lt(usersTable.autoTopupAttemptAt, expiry),
          ),
        ),
      )
      .returning({ attemptId: usersTable.autoTopupAttemptId });
    if (updated.length === 0) return null;
    return { attemptId };
  } catch (err) {
    logger.error({ err, userId }, "auto-topup: lease acquisition errored");
    return null;
  }
}

async function releaseAutoTopupLease(
  userId: string,
  attemptId: string,
): Promise<void> {
  // Only clear the lease we own — never overwrite a newer attempt that may
  // have superseded ours after lease expiry.
  await db
    .update(usersTable)
    .set({ autoTopupAttemptId: null, autoTopupAttemptAt: null })
    .where(
      and(
        eq(usersTable.id, userId),
        eq(usersTable.autoTopupAttemptId, attemptId),
      ),
    );
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Apply credit topup atomically (insert ledger row + bump balance) inside a
 * transaction, with bounded retries for transient DB failures. Idempotent:
 * if the same sessionId is already recorded, this is a no-op success.
 */
async function applyCreditWithRetry(args: {
  userId: string;
  sessionId: string;
  creditCents: number;
  amountPaidCents: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const MAX_ATTEMPTS = 3;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(creditTopupsTable)
          .values({
            stripeSessionId: args.sessionId,
            userId: args.userId,
            creditCents: args.creditCents,
            amountPaidCents: args.amountPaidCents,
          })
          .onConflictDoNothing()
          .returning({ id: creditTopupsTable.stripeSessionId });
        if (inserted.length > 0) {
          await tx
            .update(usersTable)
            .set({
              creditCents: dsql`${usersTable.creditCents} + ${args.creditCents}`,
            })
            .where(eq(usersTable.id, args.userId));
        }
      });
      return { ok: true };
    } catch (err) {
      lastErr = err;
      logger.warn(
        { err, userId: args.userId, sessionId: args.sessionId, attempt },
        "auto-topup: credit-apply attempt failed, retrying",
      );
      // Tiny exponential backoff (50ms, 150ms) — best-effort, since the
      // request handler is fire-and-forget.
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 50 * Math.pow(3, attempt - 1)));
      }
    }
  }
  return {
    ok: false,
    error: lastErr instanceof Error ? lastErr.message : String(lastErr),
  };
}

/**
 * Fire-and-forget wrapper: triggers auto-topup in the background after a
 * billable action. Errors are logged but never bubble up to the caller.
 */
export function fireAutoTopupCheck(userId: string): void {
  void attemptAutoTopupIfNeeded(userId).catch((err) => {
    logger.error({ err, userId }, "auto-topup check crashed");
  });
}
