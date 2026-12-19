// Pure helpers for the human-in-the-loop (HITL) review queue (Sprint 7).
// Kept side-effect-free so they can be unit-tested without a database.

import type { ApiKey } from "@workspace/db";

export type ReviewStatus =
  | "pending"
  | "in_progress"
  | "approved"
  | "rejected";

export type ReviewAction =
  | "route" // schema-fail extraction enters the queue
  | "claim" // reviewer locks an item
  | "release" // reviewer abandons or 30-min lock expires
  | "approve" // reviewer submits corrected JSON
  | "reject"; // reviewer marks PDF unparseable

const TRANSITIONS: Record<
  ReviewStatus | "null",
  Partial<Record<ReviewAction, ReviewStatus>>
> = {
  null: { route: "pending" },
  pending: { claim: "in_progress" },
  in_progress: {
    release: "pending",
    approve: "approved",
    reject: "rejected",
  },
  approved: {}, // terminal
  rejected: {}, // terminal
};

/**
 * Returns the next review status for a legal transition, or null if the
 * action is not allowed from the given state. Pass `current = null` for
 * extractions that aren't in the queue yet.
 */
export function nextReviewState(
  current: ReviewStatus | null,
  action: ReviewAction,
): ReviewStatus | null {
  const key = current ?? "null";
  const next = TRANSITIONS[key][action];
  return next ?? null;
}

/**
 * Decide whether a freshly-extracted, schema-failed result should be
 * queued for human review or fall through to the existing zero-bill
 * policy. Schema-valid results never enter the queue.
 */
export function shouldRouteToReview(
  key: Pick<ApiKey, "reviewRoutingEnabled">,
  result: { schemaValid: boolean | null },
): boolean {
  return key.reviewRoutingEnabled === true && result.schemaValid === false;
}

const MIN_PREMIUM_CENTS = 1;

/**
 * Compute the premium charge in cents for a reviewer-approved extraction.
 * Multiplier is clamped to [1, 100]. Result is at least 1 cent so we
 * never silently drop a billable event when the original cost rounded to
 * zero.
 */
export function computeReviewPremiumCents(
  originalCostCents: number,
  multiplier: number,
): number {
  if (!Number.isFinite(originalCostCents) || originalCostCents < 0) return 0;
  const clamped = Math.min(
    100,
    Math.max(1, Math.floor(Number.isFinite(multiplier) ? multiplier : 1)),
  );
  const raw = Math.ceil(originalCostCents * clamped);
  return Math.max(MIN_PREMIUM_CENTS, raw);
}

/**
 * Reviewer claim lock TTL. After this many ms a `pending` item that's
 * still flagged `in_progress` may be re-claimed by a different reviewer.
 */
export const REVIEW_CLAIM_TTL_MS = 30 * 60 * 1000;

export function isClaimExpired(
  claimedAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!claimedAt) return true;
  return now.getTime() - claimedAt.getTime() > REVIEW_CLAIM_TTL_MS;
}
