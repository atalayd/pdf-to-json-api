import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeReviewPremiumCents,
  isClaimExpired,
  nextReviewState,
  REVIEW_CLAIM_TTL_MS,
  shouldRouteToReview,
} from "../src/lib/review";

describe("nextReviewState (FSM)", () => {
  it("routes only from null", () => {
    assert.equal(nextReviewState(null, "route"), "pending");
    assert.equal(nextReviewState("pending", "route"), null);
    assert.equal(nextReviewState("in_progress", "route"), null);
    assert.equal(nextReviewState("approved", "route"), null);
    assert.equal(nextReviewState("rejected", "route"), null);
  });

  it("claim only from pending", () => {
    assert.equal(nextReviewState("pending", "claim"), "in_progress");
    assert.equal(nextReviewState(null, "claim"), null);
    assert.equal(nextReviewState("in_progress", "claim"), null);
    assert.equal(nextReviewState("approved", "claim"), null);
  });

  it("release goes back to pending", () => {
    assert.equal(nextReviewState("in_progress", "release"), "pending");
    assert.equal(nextReviewState("pending", "release"), null);
  });

  it("approve / reject only from in_progress", () => {
    assert.equal(nextReviewState("in_progress", "approve"), "approved");
    assert.equal(nextReviewState("in_progress", "reject"), "rejected");
    assert.equal(nextReviewState("pending", "approve"), null);
    assert.equal(nextReviewState("pending", "reject"), null);
    assert.equal(nextReviewState(null, "approve"), null);
  });

  it("terminal states reject every action", () => {
    for (const action of ["route", "claim", "release", "approve", "reject"] as const) {
      assert.equal(nextReviewState("approved", action), null, `approved+${action}`);
      assert.equal(nextReviewState("rejected", action), null, `rejected+${action}`);
    }
  });
});

describe("shouldRouteToReview", () => {
  it("true only when key opted in AND validation failed", () => {
    assert.equal(
      shouldRouteToReview({ reviewRoutingEnabled: true }, { schemaValid: false }),
      true,
    );
    assert.equal(
      shouldRouteToReview({ reviewRoutingEnabled: true }, { schemaValid: true }),
      false,
    );
    assert.equal(
      shouldRouteToReview({ reviewRoutingEnabled: true }, { schemaValid: null }),
      false,
    );
    assert.equal(
      shouldRouteToReview({ reviewRoutingEnabled: false }, { schemaValid: false }),
      false,
    );
  });
});

describe("computeReviewPremiumCents", () => {
  it("multiplies cents by clamped multiplier", () => {
    assert.equal(computeReviewPremiumCents(2, 5), 10);
    assert.equal(computeReviewPremiumCents(7, 3), 21);
  });

  it("never returns less than 1 cent for billable extractions", () => {
    assert.equal(computeReviewPremiumCents(0, 5), 1);
    assert.equal(computeReviewPremiumCents(0.1, 1), 1);
  });

  it("clamps multiplier to [1, 100]", () => {
    assert.equal(computeReviewPremiumCents(2, 0), 2);
    assert.equal(computeReviewPremiumCents(2, -50), 2);
    assert.equal(computeReviewPremiumCents(2, 1000), 200);
  });

  it("floors a fractional multiplier", () => {
    assert.equal(computeReviewPremiumCents(2, 5.9), 10);
  });

  it("treats non-finite or negative cost as 0 → minimum charge", () => {
    assert.equal(computeReviewPremiumCents(NaN, 5), 0);
    assert.equal(computeReviewPremiumCents(-3, 5), 0);
  });

  it("ceils fractional totals so rounding can never undercharge", () => {
    assert.equal(computeReviewPremiumCents(0.5, 3), 2);
  });
});

describe("isClaimExpired", () => {
  it("treats null claim as expired", () => {
    assert.equal(isClaimExpired(null), true);
    assert.equal(isClaimExpired(undefined), true);
  });

  it("respects the TTL boundary", () => {
    const now = new Date("2025-01-01T12:00:00Z");
    const fresh = new Date(now.getTime() - 1000);
    const stale = new Date(now.getTime() - REVIEW_CLAIM_TTL_MS - 1);
    assert.equal(isClaimExpired(fresh, now), false);
    assert.equal(isClaimExpired(stale, now), true);
  });
});
