import { Router, type IRouter } from "express";
import { and, desc, eq, gte, lte, lt, ilike, or, type SQL } from "drizzle-orm";
import { db, extractionsTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { listEvents, serializeEvent } from "../lib/events";

const router: IRouter = Router();

function serialize(row: typeof extractionsTable.$inferSelect) {
  return {
    id: row.id,
    filename: row.filename ?? null,
    documentType: row.documentType ?? null,
    status: row.status,
    latencyMs: row.latencyMs,
    pages: row.pages,
    costCents: row.costCents,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    errorMessage: row.errorMessage ?? null,
    schemaValid: row.schemaValid ?? null,
    retryCount: row.retryCount ?? 0,
    reviewStatus: row.reviewStatus ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewPremiumCents: row.reviewPremiumCents,
  };
}

function pickQuery(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
}

function parseDate(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

router.get("/extractions", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;

  // Pagination — cursor is ISO timestamp of the last seen `createdAt`.
  const rawLimit = pickQuery(req.query["limit"]);
  let limit = parseInt(rawLimit ?? "50", 10);
  if (Number.isNaN(limit) || limit <= 0) limit = 50;
  if (limit > 200) limit = 200;

  // Cursor encodes both createdAt and id so we don't skip rows that share a
  // millisecond timestamp (common during bulk uploads). Format: "<iso>__<id>".
  const rawCursor = pickQuery(req.query["cursor"]);
  let cursorTime: Date | undefined;
  let cursorId: string | undefined;
  if (rawCursor) {
    const sep = rawCursor.indexOf("__");
    if (sep > 0) {
      cursorTime = parseDate(rawCursor.slice(0, sep));
      cursorId = rawCursor.slice(sep + 2);
    } else {
      // Backwards-compat: legacy clients sending a bare ISO timestamp.
      cursorTime = parseDate(rawCursor);
    }
  }
  const search = pickQuery(req.query["search"])?.trim();
  const status = pickQuery(req.query["status"]);
  const source = pickQuery(req.query["source"]);
  const documentType = pickQuery(req.query["documentType"])?.trim();
  const schemaValidRaw = pickQuery(req.query["schemaValid"]);
  const from = parseDate(pickQuery(req.query["from"]));
  const to = parseDate(pickQuery(req.query["to"]));

  const filters: SQL[] = [eq(extractionsTable.userId, userId)];
  if (cursorTime && cursorId) {
    // (createdAt, id) tuple comparison — strictly less-than so we never
    // re-emit the row at the boundary.
    const tuple = or(
      lt(extractionsTable.createdAt, cursorTime),
      and(
        eq(extractionsTable.createdAt, cursorTime),
        lt(extractionsTable.id, cursorId),
      ),
    );
    if (tuple) filters.push(tuple);
  } else if (cursorTime) {
    filters.push(lt(extractionsTable.createdAt, cursorTime));
  }
  if (status) filters.push(eq(extractionsTable.status, status));
  if (source) filters.push(eq(extractionsTable.source, source));
  if (documentType) filters.push(eq(extractionsTable.documentType, documentType));
  if (schemaValidRaw === "true") {
    filters.push(eq(extractionsTable.schemaValid, true));
  } else if (schemaValidRaw === "false") {
    filters.push(eq(extractionsTable.schemaValid, false));
  }
  if (from) filters.push(gte(extractionsTable.createdAt, from));
  if (to) filters.push(lte(extractionsTable.createdAt, to));
  if (search) {
    const pattern = `%${search.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const term = or(
      ilike(extractionsTable.filename, pattern),
      ilike(extractionsTable.id, pattern),
    );
    if (term) filters.push(term);
  }

  // Fetch one extra to compute nextCursor without an extra count query.
  const rows = await db
    .select()
    .from(extractionsTable)
    .where(and(...filters))
    .orderBy(desc(extractionsTable.createdAt), desc(extractionsTable.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const trimmed = hasMore ? rows.slice(0, limit) : rows;
  const last = trimmed[trimmed.length - 1];
  const nextCursor =
    hasMore && last
      ? `${last.createdAt.toISOString()}__${last.id}`
      : null;

  res.json({
    items: trimmed.map(serialize),
    nextCursor,
  });
});

router.get("/extractions/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [row] = await db
    .select()
    .from(extractionsTable)
    .where(and(eq(extractionsTable.id, raw), eq(extractionsTable.userId, userId)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({
    ...serialize(row),
    schemaJson: row.schemaJson ?? null,
    resultJson: row.resultJson ?? null,
    validationErrors: (row.validationErrors as string[] | null) ?? null,
    correctedData: row.correctedData ?? null,
    reviewNote: row.reviewNote ?? null,
    events: (await listEvents(row.id)).map(serializeEvent),
  });
});

export default router;
