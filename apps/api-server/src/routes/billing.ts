import { Router, type IRouter } from "express";
import { eq, sql as dsql } from "drizzle-orm";
import type Stripe from "stripe";
import { db, usersTable, creditTopupsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { BillingDisabledError, billingEnabled, getStripe } from "../lib/stripeClient";
import { attemptAutoTopupIfNeeded } from "../lib/autoTopup";
import { creditCentsForPrice, readCreditCents } from "../lib/stripeCredits";

const router: IRouter = Router();

async function ensureCustomer(
  userId: string,
  email: string | null,
): Promise<string> {
  const [u] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (u?.stripeCustomerId) return u.stripeCustomerId;

  const stripe = getStripe();
  const customer = await stripe.customers.create({
    email: email ?? undefined,
    metadata: { userId },
  });
  await db
    .update(usersTable)
    .set({ stripeCustomerId: customer.id })
    .where(eq(usersTable.id, userId));
  return customer.id;
}

router.get(
  "/billing/products",
  requireAuth,
  async (_req, res): Promise<void> => {
    if (!billingEnabled()) {
      res.json([]);
      return;
    }
    // Credit packs are one-time Stripe prices. See scripts/seed-stripe.mjs.
    const prices = await getStripe().prices.list({
      active: true,
      type: "one_time",
      expand: ["data.product"],
      limit: 20,
    });
    const out = prices.data
      .filter((p) => typeof p.product === "object" && !("deleted" in p.product) && p.product.active)
      .filter((p) => typeof p.unit_amount === "number" && p.unit_amount > 0)
      .sort((a, b) => (a.unit_amount ?? 0) - (b.unit_amount ?? 0))
      .map((p) => {
        const product = p.product as Stripe.Product;
        return {
          id: product.id,
          name: product.name,
          description: product.description ?? null,
          priceId: p.id,
          unitAmountCents: p.unit_amount ?? 0,
          currency: p.currency,
          creditCents: creditCentsForPrice(p) ?? p.unit_amount ?? 0,
        };
      });
    res.json(out);
  },
);

// Every route below talks to Stripe, so it answers 503 when billing is off.
router.use("/billing", (_req, res, next) => {
  if (billingEnabled()) {
    next();
    return;
  }
  res.status(503).json({ error: new BillingDisabledError().message });
});

router.post(
  "/billing/checkout",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const priceId = req.body?.priceId;
    if (typeof priceId !== "string" || !priceId) {
      res.status(400).json({ error: "priceId required" });
      return;
    }
    const [u] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    const customerId = await ensureCustomer(userId, u?.email ?? null);

    const stripe = getStripe();
    const origin =
      req.headers.origin ??
      `${req.protocol}://${req.get("host") ?? "localhost"}`;
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity: 1 }],
      // Save the card so we can later make off-session auto-topup charges.
      payment_intent_data: {
        setup_future_usage: "off_session",
      },
      success_url: `${origin}/billing?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/billing?status=cancel`,
      metadata: { userId, priceId },
    });
    res.json({ url: session.url ?? "" });
  },
);

router.post(
  "/billing/finalize",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const sessionId = req.body?.sessionId;
    if (typeof sessionId !== "string" || !sessionId) {
      res.status(400).json({ error: "sessionId required" });
      return;
    }

    const [existing] = await db
      .select()
      .from(creditTopupsTable)
      .where(eq(creditTopupsTable.stripeSessionId, sessionId))
      .limit(1);
    if (existing) {
      res.json({
        credited: false,
        creditCents: existing.creditCents,
        alreadyApplied: true,
      });
      return;
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["line_items.data.price.product", "payment_intent"],
    });
    if (session.metadata?.["userId"] !== userId) {
      res.status(403).json({ error: "Session does not belong to user" });
      return;
    }
    if (session.payment_status !== "paid") {
      res
        .status(409)
        .json({ error: `Session not paid (status: ${session.payment_status})` });
      return;
    }

    let credit = 0;
    for (const li of session.line_items?.data ?? []) {
      const price = li.price ?? null;
      const product = price?.product;
      const productMeta =
        product && typeof product === "object" && "metadata" in product
          ? (product.metadata as Record<string, unknown> | null)
          : null;
      const perUnit = readCreditCents(price?.metadata ?? null, productMeta);
      if (perUnit !== null) credit += perUnit * (li.quantity ?? 1);
    }
    if (credit === 0) credit = session.amount_total ?? 0;

    // Atomic, idempotent: only credit when our INSERT actually wins the race.
    const inserted = await db
      .insert(creditTopupsTable)
      .values({
        stripeSessionId: sessionId,
        userId,
        creditCents: credit,
        amountPaidCents: session.amount_total ?? 0,
      })
      .onConflictDoNothing()
      .returning({ id: creditTopupsTable.stripeSessionId });

    if (inserted.length === 0) {
      const [now] = await db
        .select()
        .from(creditTopupsTable)
        .where(eq(creditTopupsTable.stripeSessionId, sessionId))
        .limit(1);
      res.json({
        credited: false,
        creditCents: now?.creditCents ?? credit,
        alreadyApplied: true,
      });
      return;
    }

    await db
      .update(usersTable)
      .set({ creditCents: dsql`${usersTable.creditCents} + ${credit}` })
      .where(eq(usersTable.id, userId));

    // Capture a payment method for future off-session auto-topups. We prefer
    // the PI's saved payment_method (created with setup_future_usage), and
    // also set it as the customer's invoice_settings default for portability.
    try {
      const pi = session.payment_intent;
      let paymentMethodId: string | null = null;
      if (pi && typeof pi === "object" && "payment_method" in pi) {
        const pm = pi.payment_method;
        if (typeof pm === "string") paymentMethodId = pm;
        else if (pm && typeof pm === "object" && "id" in pm)
          paymentMethodId = (pm as { id: string }).id;
      }
      if (paymentMethodId && session.customer) {
        const customerId =
          typeof session.customer === "string"
            ? session.customer
            : session.customer.id;
        await stripe.customers.update(customerId, {
          invoice_settings: { default_payment_method: paymentMethodId },
        });
        await db
          .update(usersTable)
          .set({ defaultPaymentMethodId: paymentMethodId })
          .where(eq(usersTable.id, userId));
      }
    } catch (err) {
      req.log.warn({ err }, "could not persist default payment method");
    }

    res.json({ credited: true, creditCents: credit, alreadyApplied: false });
  },
);

router.post(
  "/billing/portal",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const [u] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    const customerId = await ensureCustomer(userId, u?.email ?? null);

    const stripe = getStripe();
    const origin =
      req.headers.origin ??
      `${req.protocol}://${req.get("host") ?? "localhost"}`;
    const portal = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${origin}/billing`,
    });
    res.json({ url: portal.url });
  },
);

router.post(
  "/billing/auto-topup/charge",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const result = await attemptAutoTopupIfNeeded(userId);
    res.json(result);
  },
);

export default router;
