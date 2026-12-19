import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

function serialize(u: typeof usersTable.$inferSelect) {
  return {
    id: u.id,
    email: u.email ?? null,
    name: u.name ?? null,
    creditCents: u.creditCents,
    stripeCustomerId: u.stripeCustomerId ?? null,
    lowCreditThresholdCents: u.lowCreditThresholdCents,
    autoTopupEnabled: u.autoTopupEnabled,
    autoTopupPackPriceId: u.autoTopupPackPriceId ?? null,
    hasPaymentMethod: Boolean(u.defaultPaymentMethodId),
  };
}

router.get("/me", requireAuth, async (req, res): Promise<void> => {
  const [u] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.userId!))
    .limit(1);
  if (!u) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json(serialize(u));
});

router.put(
  "/me/auto-topup",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const body = req.body ?? {};
    const enabled = body.autoTopupEnabled;
    const threshold = body.lowCreditThresholdCents;
    const priceId = body.autoTopupPackPriceId;

    if (typeof enabled !== "boolean") {
      res.status(400).json({ error: "autoTopupEnabled (boolean) required" });
      return;
    }
    if (
      typeof threshold !== "number" ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 1_000_000
    ) {
      res.status(400).json({
        error: "lowCreditThresholdCents must be a non-negative integer ≤ 1000000",
      });
      return;
    }
    if (
      priceId !== undefined &&
      priceId !== null &&
      (typeof priceId !== "string" || priceId.length > 200)
    ) {
      res.status(400).json({ error: "autoTopupPackPriceId must be a string or null" });
      return;
    }

    if (enabled) {
      const [u] = await db
        .select({
          stripeCustomerId: usersTable.stripeCustomerId,
          defaultPaymentMethodId: usersTable.defaultPaymentMethodId,
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      if (!u?.defaultPaymentMethodId) {
        res.status(400).json({
          error:
            "No saved payment method on file. Buy a credit pack first so we can save your card for off-session charges.",
        });
        return;
      }
      if (!priceId) {
        res
          .status(400)
          .json({ error: "Pick a credit pack to use for auto-topup." });
        return;
      }
    }

    await db
      .update(usersTable)
      .set({
        autoTopupEnabled: enabled,
        lowCreditThresholdCents: Math.floor(threshold),
        autoTopupPackPriceId:
          priceId === undefined ? null : (priceId as string | null),
      })
      .where(eq(usersTable.id, userId));

    const [updated] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json(serialize(updated));
  },
);

export default router;
