import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, apiKeysTable, extractionsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { generateApiKeySecret, newId } from "../lib/apiKey";
import { startOfUtcMonth } from "../lib/limits";

const router: IRouter = Router();

const MAX_RATE = 10000;
const MIN_RATE = 1;

function parseRateLimit(value: unknown): number | null | "invalid" {
  if (value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    return "invalid";
  }
  if (value < MIN_RATE || value > MAX_RATE) return "invalid";
  return value;
}

function parseMonthlyCap(value: unknown): number | null | "invalid" | "unset" {
  if (value === undefined) return "unset";
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    return "invalid";
  }
  if (value < 1) return "invalid";
  return value;
}

function parseReviewRoutingEnabled(value: unknown): boolean | "invalid" | "unset" {
  if (value === undefined) return "unset";
  if (typeof value !== "boolean") return "invalid";
  return value;
}

const MIN_PREMIUM_MULTIPLIER = 1;
const MAX_PREMIUM_MULTIPLIER = 100;

function parseReviewPremiumMultiplier(
  value: unknown,
): number | "invalid" | "unset" {
  if (value === undefined) return "unset";
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value)
  ) {
    return "invalid";
  }
  if (value < MIN_PREMIUM_MULTIPLIER || value > MAX_PREMIUM_MULTIPLIER) {
    return "invalid";
  }
  return value;
}

router.get("/keys", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const monthStart = startOfUtcMonth(new Date());
  const rows = await db
    .select({
      id: apiKeysTable.id,
      name: apiKeysTable.name,
      prefix: apiKeysTable.prefix,
      lastFour: apiKeysTable.lastFour,
      createdAt: apiKeysTable.createdAt,
      lastUsedAt: apiKeysTable.lastUsedAt,
      revokedAt: apiKeysTable.revokedAt,
      rateLimitPerMin: apiKeysTable.rateLimitPerMin,
      monthlyCap: apiKeysTable.monthlyCap,
      reviewRoutingEnabled: apiKeysTable.reviewRoutingEnabled,
      reviewPremiumMultiplier: apiKeysTable.reviewPremiumMultiplier,
      callCount: sql<number>`coalesce(count(${extractionsTable.id}), 0)::int`,
      monthlyUsage: sql<number>`coalesce(sum(case when ${extractionsTable.status} = 'success' and ${extractionsTable.createdAt} >= ${monthStart} then 1 else 0 end), 0)::int`,
    })
    .from(apiKeysTable)
    .leftJoin(extractionsTable, eq(extractionsTable.apiKeyId, apiKeysTable.id))
    .where(eq(apiKeysTable.userId, userId))
    .groupBy(apiKeysTable.id)
    .orderBy(desc(apiKeysTable.createdAt));

  res.json(
    rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      revokedAt: r.revokedAt?.toISOString() ?? null,
    })),
  );
});

router.post("/keys", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 80) {
    res.status(400).json({ error: "name is required (1-80 chars)" });
    return;
  }

  const rate = parseRateLimit(req.body?.rateLimitPerMin);
  if (rate === "invalid") {
    res.status(400).json({
      error: `rateLimitPerMin must be an integer between ${MIN_RATE} and ${MAX_RATE}`,
    });
    return;
  }
  const cap = parseMonthlyCap(req.body?.monthlyCap);
  if (cap === "invalid") {
    res.status(400).json({ error: "monthlyCap must be a positive integer or null" });
    return;
  }

  const { secret, prefix, lastFour, hash } = generateApiKeySecret();
  const id = newId("key");
  const insertValues: typeof apiKeysTable.$inferInsert = {
    id,
    userId,
    name,
    prefix,
    lastFour,
    keyHash: hash,
  };
  if (rate !== null) insertValues.rateLimitPerMin = rate;
  if (cap !== "unset") insertValues.monthlyCap = cap;

  const [row] = await db.insert(apiKeysTable).values(insertValues).returning();
  if (!row) {
    res.status(500).json({ error: "Failed to create key" });
    return;
  }
  res.status(201).json({
    key: {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      lastFour: row.lastFour,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: null,
      revokedAt: null,
      callCount: 0,
      rateLimitPerMin: row.rateLimitPerMin,
      monthlyCap: row.monthlyCap,
      reviewRoutingEnabled: row.reviewRoutingEnabled,
      reviewPremiumMultiplier: row.reviewPremiumMultiplier,
      monthlyUsage: 0,
    },
    secret,
  });
});

router.patch("/keys/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }

  const rate = parseRateLimit(req.body?.rateLimitPerMin);
  if (rate === "invalid") {
    res.status(400).json({
      error: `rateLimitPerMin must be an integer between ${MIN_RATE} and ${MAX_RATE}`,
    });
    return;
  }
  const cap = parseMonthlyCap(req.body?.monthlyCap);
  if (cap === "invalid") {
    res.status(400).json({ error: "monthlyCap must be a positive integer or null" });
    return;
  }
  const routing = parseReviewRoutingEnabled(req.body?.reviewRoutingEnabled);
  if (routing === "invalid") {
    res
      .status(400)
      .json({ error: "reviewRoutingEnabled must be boolean" });
    return;
  }
  const multiplier = parseReviewPremiumMultiplier(
    req.body?.reviewPremiumMultiplier,
  );
  if (multiplier === "invalid") {
    res.status(400).json({
      error: `reviewPremiumMultiplier must be an integer between ${MIN_PREMIUM_MULTIPLIER} and ${MAX_PREMIUM_MULTIPLIER}`,
    });
    return;
  }

  const updates: Partial<typeof apiKeysTable.$inferInsert> = {};
  if (rate !== null) updates.rateLimitPerMin = rate;
  if (cap !== "unset") updates.monthlyCap = cap;
  if (routing !== "unset") updates.reviewRoutingEnabled = routing;
  if (multiplier !== "unset") updates.reviewPremiumMultiplier = multiplier;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  const [row] = await db
    .update(apiKeysTable)
    .set(updates)
    .where(and(eq(apiKeysTable.id, raw), eq(apiKeysTable.userId, userId)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Key not found" });
    return;
  }

  const monthStart = startOfUtcMonth(new Date());
  const [counts] = await db
    .select({
      callCount: sql<number>`coalesce(count(${extractionsTable.id}), 0)::int`,
      monthlyUsage: sql<number>`coalesce(sum(case when ${extractionsTable.status} = 'success' and ${extractionsTable.createdAt} >= ${monthStart} then 1 else 0 end), 0)::int`,
    })
    .from(extractionsTable)
    .where(eq(extractionsTable.apiKeyId, row.id));

  res.json({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    lastFour: row.lastFour,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    rateLimitPerMin: row.rateLimitPerMin,
    monthlyCap: row.monthlyCap,
    reviewRoutingEnabled: row.reviewRoutingEnabled,
    reviewPremiumMultiplier: row.reviewPremiumMultiplier,
    callCount: counts?.callCount ?? 0,
    monthlyUsage: counts?.monthlyUsage ?? 0,
  });
});

router.delete("/keys/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [row] = await db
    .update(apiKeysTable)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeysTable.id, raw), eq(apiKeysTable.userId, userId)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Key not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
