// Outbound-webhook management endpoints.
//
//   GET    /api/webhooks
//   POST   /api/webhooks                     -> {endpoint, secret} (secret returned once)
//   PATCH  /api/webhooks/:id
//   DELETE /api/webhooks/:id
//   POST   /api/webhooks/:id/test            -> enqueues a test event
//   GET    /api/webhooks/:id/deliveries
//   POST   /api/webhooks/deliveries/:id/replay
//
// All endpoints require Clerk auth and are scoped to the caller's userId.

import { Router, type IRouter } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  db,
  webhookEndpointsTable,
  webhookDeliveriesTable,
  type WebhookEndpoint,
  type WebhookDelivery,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { newId } from "../lib/apiKey";
import {
  enqueueWebhookEvent,
  generateSigningSecret,
  isSupportedEventType,
  replayDelivery,
} from "../lib/webhooks";

const router: IRouter = Router();

const MAX_URL = 2048;
const MAX_DESC = 200;
const MAX_EVENT_TYPES = 16;

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_URL) {
    return false;
  }
  try {
    const u = new URL(value);
    // We allow http:// for localhost / dev convenience; in production the
    // sender will balk at self-signed certs anyway.
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function parseEventTypes(value: unknown): string[] | "invalid" | "unset" {
  if (value === undefined) return "unset";
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_EVENT_TYPES) {
    return "invalid";
  }
  if (!value.every(isSupportedEventType)) return "invalid";
  return Array.from(new Set(value as string[]));
}

function serializeEndpoint(row: WebhookEndpoint, includeSecret = false) {
  return {
    id: row.id,
    url: row.url,
    description: row.description ?? null,
    enabled: row.enabled,
    eventTypes: row.eventTypes as string[],
    consecutiveFailures: row.consecutiveFailures,
    lastDeliveredAt: row.lastDeliveredAt?.toISOString() ?? null,
    lastErrorAt: row.lastErrorAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    ...(includeSecret ? { secret: row.secret } : {}),
  };
}

function serializeDelivery(row: WebhookDelivery) {
  return {
    id: row.id,
    endpointId: row.endpointId,
    eventId: row.eventId,
    eventType: row.eventType,
    status: row.status,
    attempt: row.attempt,
    nextAttemptAt: row.nextAttemptAt.toISOString(),
    lastResponseCode: row.lastResponseCode ?? null,
    lastResponseBody: row.lastResponseBody ?? null,
    lastError: row.lastError ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/webhooks", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rows = await db
    .select()
    .from(webhookEndpointsTable)
    .where(
      and(
        eq(webhookEndpointsTable.userId, userId),
        isNull(webhookEndpointsTable.deletedAt),
      ),
    )
    .orderBy(desc(webhookEndpointsTable.createdAt));
  res.json(rows.map((r) => serializeEndpoint(r)));
});

router.post("/webhooks", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const body = req.body ?? {};
  if (!isHttpsUrl(body.url)) {
    res.status(400).json({ error: "url must be a valid http(s) URL" });
    return;
  }
  const description =
    typeof body.description === "string" && body.description.trim()
      ? body.description.trim().slice(0, MAX_DESC)
      : null;
  const eventTypes = parseEventTypes(body.eventTypes);
  if (eventTypes === "invalid") {
    res.status(400).json({ error: "eventTypes must be a non-empty array of supported event types" });
    return;
  }

  const secret = generateSigningSecret();
  const id = newId("wh");
  const insertValues: typeof webhookEndpointsTable.$inferInsert = {
    id,
    userId,
    url: body.url,
    secret,
  };
  if (description !== null) insertValues.description = description;
  if (eventTypes !== "unset") insertValues.eventTypes = eventTypes;

  const [row] = await db
    .insert(webhookEndpointsTable)
    .values(insertValues)
    .returning();
  if (!row) {
    res.status(500).json({ error: "Failed to create webhook endpoint" });
    return;
  }
  res.status(201).json(serializeEndpoint(row, true));
});

router.patch("/webhooks/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const body = req.body ?? {};
  const updates: Partial<typeof webhookEndpointsTable.$inferInsert> = {};
  if (body.url !== undefined) {
    if (!isHttpsUrl(body.url)) {
      res.status(400).json({ error: "url must be a valid http(s) URL" });
      return;
    }
    updates.url = body.url;
  }
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string") {
      res.status(400).json({ error: "description must be string or null" });
      return;
    }
    updates.description =
      typeof body.description === "string" && body.description.trim()
        ? body.description.trim().slice(0, MAX_DESC)
        : null;
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") {
      res.status(400).json({ error: "enabled must be boolean" });
      return;
    }
    updates.enabled = body.enabled;
    // Clear failure counter when an operator re-enables a tripped endpoint.
    if (body.enabled === true) updates.consecutiveFailures = 0;
  }
  if (body.eventTypes !== undefined) {
    const parsed = parseEventTypes(body.eventTypes);
    if (parsed === "invalid") {
      res.status(400).json({ error: "eventTypes must be a non-empty array of supported event types" });
      return;
    }
    if (parsed !== "unset") updates.eventTypes = parsed;
  }
  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  const [row] = await db
    .update(webhookEndpointsTable)
    .set(updates)
    .where(
      and(
        eq(webhookEndpointsTable.id, raw),
        eq(webhookEndpointsTable.userId, userId),
        isNull(webhookEndpointsTable.deletedAt),
      ),
    )
    .returning();
  if (!row) {
    res.status(404).json({ error: "Webhook endpoint not found" });
    return;
  }
  res.json(serializeEndpoint(row));
});

router.delete("/webhooks/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [row] = await db
    .update(webhookEndpointsTable)
    .set({ deletedAt: new Date(), enabled: false })
    .where(
      and(
        eq(webhookEndpointsTable.id, raw),
        eq(webhookEndpointsTable.userId, userId),
        isNull(webhookEndpointsTable.deletedAt),
      ),
    )
    .returning();
  if (!row) {
    res.status(404).json({ error: "Webhook endpoint not found" });
    return;
  }
  res.sendStatus(204);
});

router.post("/webhooks/:id/test", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const [endpoint] = await db
    .select()
    .from(webhookEndpointsTable)
    .where(
      and(
        eq(webhookEndpointsTable.id, raw),
        eq(webhookEndpointsTable.userId, userId),
        isNull(webhookEndpointsTable.deletedAt),
      ),
    )
    .limit(1);
  if (!endpoint) {
    res.status(404).json({ error: "Webhook endpoint not found" });
    return;
  }
  if (!endpoint.enabled) {
    res.status(409).json({ error: "Endpoint is disabled" });
    return;
  }
  const enqueued = await enqueueWebhookEvent({
    userId,
    eventType: "extraction.completed",
    data: {
      test: true,
      extraction: {
        id: "ext_test_synthetic",
        status: "success",
        documentType: "invoice",
        pages: 1,
        latencyMs: 842,
        costCents: 5,
        schemaValid: true,
        result: { invoiceNumber: "INV-1001", total: 1234.56, currency: "USD" },
      },
    },
  });
  res.status(202).json({ enqueued });
});

router.get("/webhooks/:id/deliveries", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!raw) {
    res.status(400).json({ error: "id required" });
    return;
  }
  const limitRaw = Array.isArray(req.query["limit"])
    ? req.query["limit"][0]
    : req.query["limit"];
  let limit = parseInt(typeof limitRaw === "string" ? limitRaw : "", 10);
  if (!Number.isFinite(limit) || limit <= 0) limit = 50;
  if (limit > 200) limit = 200;

  const rows = await db
    .select()
    .from(webhookDeliveriesTable)
    .where(
      and(
        eq(webhookDeliveriesTable.endpointId, raw),
        eq(webhookDeliveriesTable.userId, userId),
      ),
    )
    .orderBy(desc(webhookDeliveriesTable.createdAt))
    .limit(limit);
  res.json(rows.map(serializeDelivery));
});

router.post(
  "/webhooks/deliveries/:id/replay",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!raw) {
      res.status(400).json({ error: "id required" });
      return;
    }
    const ok = await replayDelivery(raw, userId);
    if (!ok) {
      res.status(404).json({ error: "Delivery not found" });
      return;
    }
    res.status(202).json({ replayed: true });
  },
);

export default router;
