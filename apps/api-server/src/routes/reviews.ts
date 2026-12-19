// Reviewer endpoints for the HITL queue (Sprint 7).
//
//   GET    /api/reviews/queue?status=pending|in_progress
//   GET    /api/reviews/:id
//   POST   /api/reviews/:id/claim
//   POST   /api/reviews/:id/submit       { action: 'approve' | 'reject', ... }
//
// All endpoints require reviewer-role auth (Clerk + allowlist, or the local
// user in demo mode). Every claim and decision is written to the extraction's
// audit trail.

import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db,
  apiKeysTable,
  extractionsTable,
  usageEventsTable,
  usersTable,
  type Extraction,
} from "@workspace/db";
import { requireReviewer } from "../lib/reviewerAuth";
import {
  computeReviewPremiumCents,
  isClaimExpired,
  nextReviewState,
  REVIEW_CLAIM_TTL_MS,
  type ReviewStatus,
} from "../lib/review";
import { newId } from "../lib/apiKey";
import { enqueueWebhookEvent } from "../lib/webhooks";
import { changedPaths, listEvents, recordEvents, serializeEvent } from "../lib/events";
import { validateAgainst } from "../lib/extract";

/**
 * Sentinel thrown inside the approve-transaction to roll back when the
 * customer no longer has enough credits to settle the premium. Caught
 * outside the tx so we can return a 402 instead of a 500.
 */
class InsufficientCreditsError extends Error {
  constructor(public premiumCents: number) {
    super("Insufficient credits");
  }
}

/**
 * Sentinel thrown inside the approve-transaction when the row was claimed
 * away, terminally decided, or otherwise no longer in the state the caller
 * observed. Caught outside the tx → 409.
 */
class ConcurrentSubmitError extends Error {
  constructor() {
    super("Concurrent submit");
  }
}

const router: IRouter = Router();

const QUEUE_LIMIT_DEFAULT = 50;
const QUEUE_LIMIT_MAX = 200;

function isReviewStatus(value: unknown): value is ReviewStatus {
  return (
    value === "pending" ||
    value === "in_progress" ||
    value === "approved" ||
    value === "rejected"
  );
}

// Claims store the reviewer's user id; the queue shows their email.
async function claimantEmails(rows: Extraction[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.reviewClaimedBy ? [r.reviewClaimedBy] : [])))];
  if (ids.length === 0) return new Map();
  const users = await db
    .select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(inArray(usersTable.id, ids));
  return new Map(users.flatMap((u) => (u.email ? [[u.id, u.email] as const] : [])));
}

function serializeQueueRow(row: Extraction, emails: Map<string, string>) {
  return {
    id: row.id,
    filename: row.filename ?? null,
    documentType: row.documentType ?? null,
    pages: row.pages,
    costCents: row.costCents,
    schemaValid: row.schemaValid ?? null,
    validationErrorCount: Array.isArray(row.validationErrors)
      ? row.validationErrors.length
      : 0,
    reviewStatus: row.reviewStatus as ReviewStatus | null,
    reviewClaimedBy: row.reviewClaimedBy ?? null,
    reviewClaimedByEmail: (row.reviewClaimedBy && emails.get(row.reviewClaimedBy)) || null,
    reviewClaimedAt: row.reviewClaimedAt?.toISOString() ?? null,
    reviewedBy: row.reviewedBy ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewPremiumCents: row.reviewPremiumCents,
    createdAt: row.createdAt.toISOString(),
  };
}

async function serializeDetail(row: Extraction) {
  return {
    ...serializeQueueRow(row, await claimantEmails([row])),
    schemaJson: row.schemaJson ?? null,
    resultJson: row.resultJson ?? null,
    correctedData: row.correctedData ?? null,
    reviewNote: row.reviewNote ?? null,
    validationErrors: (row.validationErrors as string[] | null) ?? null,
    events: (await listEvents(row.id)).map(serializeEvent),
  };
}

router.get("/reviews/queue", requireReviewer, async (req, res): Promise<void> => {
  const rawStatus = Array.isArray(req.query["status"])
    ? req.query["status"][0]
    : req.query["status"];
  const rawLimit = Array.isArray(req.query["limit"])
    ? req.query["limit"][0]
    : req.query["limit"];

  let limit = parseInt(typeof rawLimit === "string" ? rawLimit : "", 10);
  if (!Number.isFinite(limit) || limit <= 0) limit = QUEUE_LIMIT_DEFAULT;
  if (limit > QUEUE_LIMIT_MAX) limit = QUEUE_LIMIT_MAX;

  let statuses: ReviewStatus[];
  if (typeof rawStatus === "string" && rawStatus.length > 0) {
    if (!isReviewStatus(rawStatus)) {
      res.status(400).json({
        error: "status must be one of: pending, in_progress, approved, rejected",
      });
      return;
    }
    statuses = [rawStatus];
  } else {
    statuses = ["pending", "in_progress"];
  }

  const rows = await db
    .select()
    .from(extractionsTable)
    .where(inArray(extractionsTable.reviewStatus, statuses))
    .orderBy(desc(extractionsTable.createdAt))
    .limit(limit);

  const emails = await claimantEmails(rows);
  res.json(rows.map((row) => serializeQueueRow(row, emails)));
});

router.get("/reviews/:id", requireReviewer, async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [row] = await db
    .select()
    .from(extractionsTable)
    .where(eq(extractionsTable.id, raw))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (!row.reviewStatus) {
    res.status(404).json({ error: "Extraction is not in the review queue" });
    return;
  }
  res.json(await serializeDetail(row));
});

router.post("/reviews/:id/claim", requireReviewer, async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const reviewerId = req.userId!;
  const now = new Date();

  // Atomic claim: only succeed if currently `pending`, OR `in_progress`
  // already held by us, OR `in_progress` whose lock expired.
  const lockCutoff = new Date(now.getTime() - 30 * 60 * 1000);
  const [updated] = await db
    .update(extractionsTable)
    .set({
      reviewStatus: "in_progress",
      reviewClaimedBy: reviewerId,
      reviewClaimedAt: now,
    })
    .where(
      and(
        eq(extractionsTable.id, raw),
        or(
          eq(extractionsTable.reviewStatus, "pending"),
          and(
            eq(extractionsTable.reviewStatus, "in_progress"),
            eq(extractionsTable.reviewClaimedBy, reviewerId),
          ),
          and(
            eq(extractionsTable.reviewStatus, "in_progress"),
            sql`${extractionsTable.reviewClaimedAt} < ${lockCutoff}`,
          ),
        ),
      ),
    )
    .returning();

  if (!updated) {
    // Either the row doesn't exist, was already approved/rejected, or
    // is locked by someone else within the TTL.
    const [existing] = await db
      .select()
      .from(extractionsTable)
      .where(eq(extractionsTable.id, raw))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (
      existing.reviewStatus === "in_progress" &&
      !isClaimExpired(existing.reviewClaimedAt, now) &&
      existing.reviewClaimedBy !== reviewerId
    ) {
      res.status(409).json({
        error: "Already claimed by another reviewer",
        claimedBy: existing.reviewClaimedBy,
        claimedAt: existing.reviewClaimedAt?.toISOString() ?? null,
      });
      return;
    }
    res.status(409).json({
      error: `Cannot claim from state '${existing.reviewStatus ?? "null"}'`,
    });
    return;
  }

  await recordEvents(updated.id, [
    { step: "review_claimed", actor: reviewerId, actorLabel: req.reviewerEmail ?? null },
  ]);
  res.json(await serializeDetail(updated));
});

router.post("/reviews/:id/submit", requireReviewer, async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const reviewerId = req.userId!;
  const body = req.body ?? {};
  const action = body.action;
  const note =
    typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;

  if (action !== "approve" && action !== "reject") {
    res.status(400).json({ error: "action must be 'approve' or 'reject'" });
    return;
  }

  const [row] = await db
    .select()
    .from(extractionsTable)
    .where(eq(extractionsTable.id, raw))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const currentStatus = row.reviewStatus as ReviewStatus | null;
  const next = nextReviewState(currentStatus, action);
  if (!next) {
    res.status(409).json({
      error: `Illegal transition '${currentStatus ?? "null"}' → '${action}'`,
    });
    return;
  }

  // Only the reviewer who holds the lock may submit (or the lock has expired).
  if (
    row.reviewClaimedBy &&
    row.reviewClaimedBy !== reviewerId &&
    !isClaimExpired(row.reviewClaimedAt)
  ) {
    res.status(409).json({
      error: "Item is locked by another reviewer; claim first",
    });
    return;
  }

  const now = new Date();
  // The expected lock-holder predicate replicated in every UPDATE WHERE
  // clause so two concurrent submitters can't both win even if the
  // pre-flight read agreed they both held the lock.
  const lockCutoff = new Date(now.getTime() - REVIEW_CLAIM_TTL_MS);
  const lockHeldByCaller = or(
    isNull(extractionsTable.reviewClaimedBy),
    eq(extractionsTable.reviewClaimedBy, reviewerId),
    sql`${extractionsTable.reviewClaimedAt} < ${lockCutoff}`,
  );

  if (action === "approve") {
    if (
      body.correctedData === undefined ||
      body.correctedData === null ||
      typeof body.correctedData !== "object" ||
      Array.isArray(body.correctedData)
    ) {
      res
        .status(400)
        .json({ error: "correctedData (object) required for approve" });
      return;
    }

    // A reviewer cannot approve data that still breaks the schema. This is
    // the same check the model output had to pass.
    const check = validateAgainst(
      row.schemaJson as Record<string, unknown> | null,
      body.correctedData,
    );
    if (check.checked && !check.valid) {
      res.status(422).json({
        error: "The corrected data still fails the schema check",
        validationErrors: check.errors,
      });
      return;
    }

    // Compute the premium up-front from the (possibly stale) read so we
    // know what to bill. Inside the tx we re-check the row's status and
    // the customer's balance atomically; if anything raced, we throw and
    // the entire tx — extraction update, credit deduction, usage event —
    // is rolled back.
    let premiumCents = 0;
    let apiKeyId: string | null = row.apiKeyId ?? null;
    if (apiKeyId) {
      const [key] = await db
        .select()
        .from(apiKeysTable)
        .where(eq(apiKeysTable.id, apiKeyId))
        .limit(1);
      if (key) {
        premiumCents = computeReviewPremiumCents(
          row.modelCostCents,
          key.reviewPremiumMultiplier,
        );
      } else {
        apiKeyId = null;
      }
    }

    let updated: Extraction | undefined;
    try {
      updated = await db.transaction(async (tx) => {
        // 1. Atomically transition the extraction. The WHERE clause guards:
        //    - the row id we asked for
        //    - the status we observed (no double-approve, no approve-after-reject)
        //    - the lock holder we observed (no submit on someone else's claim)
        const [u] = await tx
          .update(extractionsTable)
          .set({
            reviewStatus: next,
            reviewedBy: reviewerId,
            reviewedAt: now,
            correctedData: body.correctedData,
            reviewNote: note,
            reviewPremiumCents: premiumCents,
            // Bring headline `costCents` up to the actual billed amount so
            // existing usage/billing surfaces stay consistent.
            costCents: row.costCents + premiumCents,
          })
          .where(
            and(
              eq(extractionsTable.id, raw),
              eq(extractionsTable.reviewStatus, currentStatus!),
              lockHeldByCaller,
            ),
          )
          .returning();
        if (!u) throw new ConcurrentSubmitError();

        await recordEvents(
          row.id,
          [
            {
              step: "review_approved",
              actor: reviewerId,
              actorLabel: req.reviewerEmail ?? null,
              detail: {
                changedFields: changedPaths(row.resultJson, body.correctedData),
                note,
                premiumCents,
                correctedData: body.correctedData,
              },
            },
          ],
          tx,
        );

        // 2. Deduct credits atomically (gated on balance). Re-using the
        //    same SQL form as `chargeCredits` so the balance check and
        //    the deduction happen in a single statement.
        if (premiumCents > 0) {
          const charged = await tx
            .update(usersTable)
            .set({
              creditCents: sql`${usersTable.creditCents} - ${premiumCents}`,
            })
            .where(
              and(
                eq(usersTable.id, row.userId),
                gte(usersTable.creditCents, premiumCents),
              ),
            )
            .returning({ id: usersTable.id });
          if (charged.length === 0) {
            throw new InsufficientCreditsError(premiumCents);
          }

          // 3. Audit log row, kept inside the tx so the ledger never
          //    diverges from the credit deduction.
          await tx.insert(usageEventsTable).values({
            id: newId("ue"),
            userId: row.userId,
            apiKeyId,
            extractionId: row.id,
            source: "api",
            costCents: premiumCents,
            inputTokens: 0,
            outputTokens: 0,
            pages: row.pages,
          });
        }

        return u;
      });
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        res.status(402).json({
          error:
            "Customer has insufficient credits to settle the review premium",
          premiumCents: err.premiumCents,
        });
        return;
      }
      if (err instanceof ConcurrentSubmitError) {
        res.status(409).json({
          error:
            "Item state changed before submit landed; reload and try again",
        });
        return;
      }
      throw err;
    }

    if (!updated) {
      res.status(500).json({ error: "Failed to update extraction" });
      return;
    }

    // Approved review → fire `extraction.completed` to the customer.
    // Reject path stays silent: the customer was never charged and we
    // surface nothing through the webhook stream by design.
    void enqueueWebhookEvent({
      userId: updated.userId,
      eventType: "extraction.completed",
      data: {
        extraction: {
          id: updated.id,
          status: "success",
          source: updated.source,
          filename: updated.filename ?? null,
          documentType: updated.documentType ?? null,
          pages: updated.pages,
          latencyMs: updated.latencyMs,
          costCents: updated.costCents,
          schemaValid: true,
          validationErrors: null,
          retryCount: updated.retryCount,
          reviewStatus: "approved",
          reviewedBy: updated.reviewedBy ?? null,
          reviewedAt: updated.reviewedAt?.toISOString() ?? null,
          result: updated.correctedData ?? null,
        },
      },
    }).catch((err) => req.log.error({ err }, "webhook enqueue failed"));

    res.json(await serializeDetail(updated));
    return;
  }

  // Reject path: no charge, no corrected data — but still atomically guard
  // the transition so two reviewers can't both flip the status.
  const [updated] = await db
    .update(extractionsTable)
    .set({
      reviewStatus: next,
      reviewedBy: reviewerId,
      reviewedAt: now,
      reviewNote: note,
      reviewPremiumCents: 0,
    })
    .where(
      and(
        eq(extractionsTable.id, raw),
        eq(extractionsTable.reviewStatus, currentStatus!),
        lockHeldByCaller,
      ),
    )
    .returning();

  if (!updated) {
    res.status(409).json({
      error: "Item state changed before submit landed; reload and try again",
    });
    return;
  }
  await recordEvents(updated.id, [
    {
      step: "review_rejected",
      actor: reviewerId,
      actorLabel: req.reviewerEmail ?? null,
      detail: { note },
    },
  ]);
  res.json(await serializeDetail(updated));
});

export default router;
