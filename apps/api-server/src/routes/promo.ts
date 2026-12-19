import { Router, type IRouter } from "express";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import {
  db,
  promoCodesTable,
  promoRedemptionsTable,
  usersTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { newId } from "./../lib/apiKey";
import { isUniqueViolation } from "../lib/dbErrors";

const router: IRouter = Router();

class PromoError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}


router.post("/promo/redeem", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const code =
    typeof req.body?.code === "string" ? req.body.code.trim().toUpperCase() : "";
  if (!code) {
    res.status(400).json({ error: "code required" });
    return;
  }

  let result: { kind: string; addedCents?: number; freeUntil?: string | null } | null = null;

  try {
    await db.transaction(async (tx) => {
      // Atomic increment: only succeeds if the code is active, not expired,
      // and (maxRedemptions IS NULL OR redemptionsCount < maxRedemptions).
      // This single statement enforces all rate gates without TOCTOU.
      const now = new Date();
      const [bumped] = await tx
        .update(promoCodesTable)
        .set({
          redemptionsCount: sql`${promoCodesTable.redemptionsCount} + 1`,
        })
        .where(
          and(
            eq(promoCodesTable.code, code),
            eq(promoCodesTable.active, true),
            or(
              isNull(promoCodesTable.expiresAt),
              gt(promoCodesTable.expiresAt, now),
            ),
            or(
              isNull(promoCodesTable.maxRedemptions),
              lt(
                promoCodesTable.redemptionsCount,
                promoCodesTable.maxRedemptions,
              ),
            ),
          ),
        )
        .returning();

      if (!bumped) {
        // Disambiguate the failure for a useful error message.
        const [exists] = await tx
          .select()
          .from(promoCodesTable)
          .where(eq(promoCodesTable.code, code))
          .limit(1);
        if (!exists) throw new PromoError(404, "Invalid code");
        if (!exists.active) throw new PromoError(410, "Code is no longer active");
        if (exists.expiresAt && exists.expiresAt.getTime() < Date.now())
          throw new PromoError(410, "Code has expired");
        throw new PromoError(410, "Code has reached its redemption limit");
      }

      // Insert redemption row — unique (code,userId) constraint blocks
      // double-redemption from the same user even under concurrency.
      // On uniqueness violation, roll back the count bump by throwing.
      try {
        await tx.insert(promoRedemptionsTable).values({
          id: newId("rdm"),
          code,
          userId,
        });
      } catch (err: unknown) {
        if (isUniqueViolation(err)) {
          throw new PromoError(409, "You have already redeemed this code");
        }
        throw err;
      }

      // Apply the reward inside the same transaction so a failure here
      // unwinds the count bump too.
      if (bumped.kind === "credit") {
        await tx
          .update(usersTable)
          .set({
            creditCents: sql`${usersTable.creditCents} + ${bumped.value}`,
          })
          .where(eq(usersTable.id, userId));
        result = { kind: "credit", addedCents: bumped.value };
      } else if (bumped.kind === "free_days") {
        const [u] = await tx
          .select({ freeUntil: usersTable.freeUntil })
          .from(usersTable)
          .where(eq(usersTable.id, userId))
          .limit(1);
        const base =
          u?.freeUntil && u.freeUntil.getTime() > Date.now()
            ? u.freeUntil.getTime()
            : Date.now();
        const next = new Date(base + bumped.value * 86400000);
        await tx
          .update(usersTable)
          .set({ freeUntil: next })
          .where(eq(usersTable.id, userId));
        result = { kind: "free_days", freeUntil: next.toISOString() };
      } else {
        throw new PromoError(500, "Unknown promo kind");
      }
    });
  } catch (err: unknown) {
    if (err instanceof PromoError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }

  res.json({ ok: true, ...(result ?? {}) });
});

export default router;
