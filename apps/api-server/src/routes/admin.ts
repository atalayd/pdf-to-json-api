import { Router, type IRouter } from "express";
import { and, desc, eq, ilike, isNull, or, sql, lt } from "drizzle-orm";
import {
  db,
  usersTable,
  apiKeysTable,
  extractionsTable,
  promoCodesTable,
  promoRedemptionsTable,
  userFeatureFlagsTable,
  adminAuditLogTable,
} from "@workspace/db";
import { requireAdmin, type AdminRequest } from "../lib/adminAuth";
import {
  FLAG_DEFS,
  getFlagsForUser,
  isKnownFlag,
  setFlagOverride,
} from "../lib/featureFlags";
import { recordAdminAction } from "../lib/audit";
import { newId } from "../lib/apiKey";
import { isUniqueViolation } from "../lib/dbErrors";

const router: IRouter = Router();

// All routes below require admin.
router.use("/admin", requireAdmin);

function pickStr(v: unknown): string | undefined {
  if (Array.isArray(v)) return typeof v[0] === "string" ? v[0] : undefined;
  return typeof v === "string" ? v : undefined;
}

function parseLimit(v: unknown, def = 50, max = 200): number {
  const s = pickStr(v);
  const n = s ? parseInt(s, 10) : def;
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.min(n, max);
}

// ── /admin/me ───────────────────────────────────────────────────────────
router.get("/admin/me", (req: AdminRequest, res) => {
  res.json({
    isAdmin: true,
    email: req.adminEmail ?? null,
    userId: req.userId!,
  });
});

// ── /admin/stats ────────────────────────────────────────────────────────
router.get("/admin/stats", async (_req, res) => {
  const [users] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(usersTable);
  const [extractions] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(extractionsTable);
  const [keys] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(apiKeysTable)
    .where(isNull(apiKeysTable.revokedAt));
  const [revenue] = await db
    .select({ cents: sql<number>`COALESCE(SUM(cost_cents)::int, 0)` })
    .from(extractionsTable);
  const [activeFree] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(usersTable)
    .where(sql`${usersTable.freeUntil} IS NOT NULL AND ${usersTable.freeUntil} > NOW()`);
  const [promos] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(promoCodesTable)
    .where(eq(promoCodesTable.active, true));
  res.json({
    users: users?.n ?? 0,
    extractions: extractions?.n ?? 0,
    apiKeys: keys?.n ?? 0,
    totalSpendCents: revenue?.cents ?? 0,
    usersOnFreePeriod: activeFree?.n ?? 0,
    activePromoCodes: promos?.n ?? 0,
  });
});

// ── /admin/users ────────────────────────────────────────────────────────
router.get("/admin/users", async (req, res) => {
  const search = pickStr(req.query.search)?.trim();
  const limit = parseLimit(req.query.limit, 50, 200);

  const where = search
    ? or(
        ilike(usersTable.email, `%${search}%`),
        ilike(usersTable.name, `%${search}%`),
        ilike(usersTable.id, `%${search}%`),
      )
    : undefined;

  const rows = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      name: usersTable.name,
      creditCents: usersTable.creditCents,
      freeUntil: usersTable.freeUntil,
      createdAt: usersTable.createdAt,
      extractionCount: sql<number>`(SELECT COUNT(*)::int FROM extractions WHERE user_id = ${usersTable.id})`,
      apiKeyCount: sql<number>`(SELECT COUNT(*)::int FROM api_keys WHERE user_id = ${usersTable.id} AND revoked_at IS NULL)`,
    })
    .from(usersTable)
    .where(where)
    .orderBy(desc(usersTable.createdAt))
    .limit(limit);

  res.json(
    rows.map((r) => ({
      ...r,
      freeUntil: r.freeUntil ? r.freeUntil.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
  );
});

router.get("/admin/users/:id", async (req, res) => {
  const id = pickStr(req.params.id);
  if (!id) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [u] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, id))
    .limit(1);
  if (!u) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const flags = await getFlagsForUser(id);
  const [counts] = await db
    .select({
      extractions: sql<number>`(SELECT COUNT(*)::int FROM extractions WHERE user_id = ${id})`,
      apiKeys: sql<number>`(SELECT COUNT(*)::int FROM api_keys WHERE user_id = ${id} AND revoked_at IS NULL)`,
      spendCents: sql<number>`COALESCE((SELECT SUM(cost_cents)::int FROM extractions WHERE user_id = ${id}), 0)`,
    })
    .from(usersTable)
    .where(eq(usersTable.id, id));
  res.json({
    id: u.id,
    email: u.email,
    name: u.name,
    creditCents: u.creditCents,
    freeUntil: u.freeUntil ? u.freeUntil.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    flags,
    counts: counts ?? { extractions: 0, apiKeys: 0, spendCents: 0 },
  });
});

router.post("/admin/users/:id/credits", async (req: AdminRequest, res) => {
  const id = pickStr(req.params.id);
  const { deltaCents, reason } = req.body ?? {};
  if (!id) {
    res.status(400).json({ error: "id required" });
    return;
  }
  if (typeof deltaCents !== "number" || !Number.isInteger(deltaCents) || deltaCents === 0) {
    res.status(400).json({ error: "deltaCents must be a non-zero integer" });
    return;
  }
  const [updated] = await db
    .update(usersTable)
    .set({
      creditCents: sql`GREATEST(${usersTable.creditCents} + ${deltaCents}, 0)`,
    })
    .where(eq(usersTable.id, id))
    .returning({
      id: usersTable.id,
      creditCents: usersTable.creditCents,
    });
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await recordAdminAction({
    actorUserId: req.userId!,
    actorEmail: req.adminEmail,
    action: "credits.adjust",
    targetType: "user",
    targetId: id,
    payload: { deltaCents, reason: typeof reason === "string" ? reason : null },
  });
  res.json(updated);
});

router.post("/admin/users/:id/free-period", async (req: AdminRequest, res) => {
  const id = pickStr(req.params.id);
  const { days } = req.body ?? {};
  if (!id) {
    res.status(400).json({ error: "id required" });
    return;
  }
  if (typeof days !== "number" || !Number.isFinite(days) || days < 0 || days > 3650) {
    res.status(400).json({ error: "days must be 0-3650 (0 clears)" });
    return;
  }
  const next = days === 0 ? null : new Date(Date.now() + days * 86400000);
  const [updated] = await db
    .update(usersTable)
    .set({ freeUntil: next })
    .where(eq(usersTable.id, id))
    .returning({ id: usersTable.id, freeUntil: usersTable.freeUntil });
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await recordAdminAction({
    actorUserId: req.userId!,
    actorEmail: req.adminEmail,
    action: "free_period.set",
    targetType: "user",
    targetId: id,
    payload: { days },
  });
  res.json({
    id: updated.id,
    freeUntil: updated.freeUntil ? updated.freeUntil.toISOString() : null,
  });
});

// ── /admin/feature-flags ────────────────────────────────────────────────
router.get("/admin/feature-flags", (_req, res) => {
  res.json(FLAG_DEFS);
});

router.put("/admin/users/:id/feature-flags/:name", async (req: AdminRequest, res) => {
  const id = pickStr(req.params.id);
  const name = pickStr(req.params.name);
  const { enabled } = req.body ?? {};
  if (!id || !name) {
    res.status(400).json({ error: "id and name required" });
    return;
  }
  if (!isKnownFlag(name)) {
    res.status(400).json({ error: "Unknown flag" });
    return;
  }
  if (enabled !== null && typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be boolean or null (clear override)" });
    return;
  }
  const [u] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.id, id))
    .limit(1);
  if (!u) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await setFlagOverride(id, name, enabled);
  await recordAdminAction({
    actorUserId: req.userId!,
    actorEmail: req.adminEmail,
    action: "feature_flag.set",
    targetType: "user",
    targetId: id,
    payload: { flagName: name, enabled },
  });
  const flags = await getFlagsForUser(id);
  res.json({ flags });
});

// ── /admin/promo-codes ──────────────────────────────────────────────────
function serializePromo(row: typeof promoCodesTable.$inferSelect) {
  return {
    code: row.code,
    description: row.description,
    kind: row.kind,
    value: row.value,
    maxRedemptions: row.maxRedemptions,
    redemptionsCount: row.redemptionsCount,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    active: row.active,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/admin/promo-codes", async (_req, res) => {
  const rows = await db
    .select()
    .from(promoCodesTable)
    .orderBy(desc(promoCodesTable.createdAt));
  res.json(rows.map(serializePromo));
});

router.post("/admin/promo-codes", async (req: AdminRequest, res) => {
  const {
    code,
    description,
    kind,
    value,
    maxRedemptions,
    expiresAt,
  } = req.body ?? {};

  let normalizedCode = typeof code === "string" ? code.trim().toUpperCase() : "";
  if (!normalizedCode) {
    // Auto-generate a friendly 10-char code.
    normalizedCode = `EXT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }
  if (!/^[A-Z0-9_-]{3,40}$/.test(normalizedCode)) {
    res.status(400).json({ error: "code must be 3-40 chars (A-Z, 0-9, _ or -)" });
    return;
  }
  if (kind !== "credit" && kind !== "free_days") {
    res.status(400).json({ error: "kind must be 'credit' or 'free_days'" });
    return;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    res.status(400).json({ error: "value must be a positive integer" });
    return;
  }
  if (kind === "free_days" && value > 3650) {
    res.status(400).json({ error: "free_days value too large" });
    return;
  }
  const max =
    maxRedemptions === undefined || maxRedemptions === null
      ? null
      : typeof maxRedemptions === "number" && Number.isInteger(maxRedemptions) && maxRedemptions > 0
        ? maxRedemptions
        : "invalid";
  if (max === "invalid") {
    res.status(400).json({ error: "maxRedemptions must be positive int or null" });
    return;
  }
  let expiry: Date | null = null;
  if (expiresAt) {
    const d = new Date(expiresAt);
    if (Number.isNaN(d.getTime())) {
      res.status(400).json({ error: "expiresAt must be a valid ISO date" });
      return;
    }
    expiry = d;
  }

  try {
    const [row] = await db
      .insert(promoCodesTable)
      .values({
        code: normalizedCode,
        description: typeof description === "string" ? description : null,
        kind,
        value,
        maxRedemptions: max,
        expiresAt: expiry,
        active: true,
        createdBy: req.adminEmail ?? req.userId!,
      })
      .returning();
    await recordAdminAction({
      actorUserId: req.userId!,
      actorEmail: req.adminEmail,
      action: "promo.create",
      targetType: "promo_code",
      targetId: normalizedCode,
      payload: { kind, value, maxRedemptions: max },
    });
    res.status(201).json(serializePromo(row));
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      res.status(409).json({ error: "Code already exists" });
      return;
    }
    throw err;
  }
});

router.patch("/admin/promo-codes/:code", async (req: AdminRequest, res) => {
  const code = pickStr(req.params.code)?.toUpperCase();
  const { active } = req.body ?? {};
  if (!code) {
    res.status(400).json({ error: "code required" });
    return;
  }
  if (typeof active !== "boolean") {
    res.status(400).json({ error: "active must be boolean" });
    return;
  }
  const [row] = await db
    .update(promoCodesTable)
    .set({ active })
    .where(eq(promoCodesTable.code, code))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Code not found" });
    return;
  }
  await recordAdminAction({
    actorUserId: req.userId!,
    actorEmail: req.adminEmail,
    action: "promo.toggle",
    targetType: "promo_code",
    targetId: code,
    payload: { active },
  });
  res.json(serializePromo(row));
});

router.delete("/admin/promo-codes/:code", async (req: AdminRequest, res) => {
  const code = pickStr(req.params.code)?.toUpperCase();
  if (!code) {
    res.status(400).json({ error: "code required" });
    return;
  }
  const result = await db
    .delete(promoCodesTable)
    .where(eq(promoCodesTable.code, code))
    .returning({ code: promoCodesTable.code });
  if (result.length === 0) {
    res.status(404).json({ error: "Code not found" });
    return;
  }
  await recordAdminAction({
    actorUserId: req.userId!,
    actorEmail: req.adminEmail,
    action: "promo.delete",
    targetType: "promo_code",
    targetId: code,
  });
  res.status(204).end();
});

// ── /admin/audit-log ────────────────────────────────────────────────────
router.get("/admin/audit-log", async (req, res) => {
  const limit = parseLimit(req.query.limit, 100, 500);
  const rows = await db
    .select()
    .from(adminAuditLogTable)
    .orderBy(desc(adminAuditLogTable.createdAt))
    .limit(limit);
  res.json(
    rows.map((r) => ({
      id: r.id,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      payload: r.payload,
      createdAt: r.createdAt.toISOString(),
    })),
  );
});

export default router;
