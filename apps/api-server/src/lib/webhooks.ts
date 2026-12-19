// Outbound webhook delivery system.
//
// `enqueueWebhookEvent` fans an event out to one row in webhook_deliveries
// per matching enabled endpoint. `startWebhookWorker` runs in the background
// and POSTs pending/failed-but-due rows with HMAC-SHA256 signed bodies, then
// schedules retries on an exponential schedule.

import crypto from "node:crypto";
import { and, eq, lte, or, sql, isNull } from "drizzle-orm";
import {
  db,
  webhookEndpointsTable,
  webhookDeliveriesTable,
  type WebhookEndpoint,
} from "@workspace/db";
import { newId } from "./apiKey";
import { logger } from "./logger";

// The first try, then one retry after each of these delays. After the sixth
// failed try the row is marked `dead` and never retried.
export const RETRY_SCHEDULE_MS = [
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  12 * 60 * 60_000,
] as const;

// How long to wait after `attempt` failed tries, or null once every retry has
// been used.
export function nextRetryDelayMs(attempt: number): number | null {
  return RETRY_SCHEDULE_MS[attempt - 1] ?? null;
}
export const DELIVERY_TIMEOUT_MS = 10_000;
export const SIGNATURE_TOLERANCE_S = 5 * 60;

const WORKER_INTERVAL_MS = 5_000;
const WORKER_BATCH = 25;
// Rows stuck in `in_flight` longer than this are presumed orphaned (worker
// crashed / process restarted mid-delivery) and reclaimed as `failed` so the
// normal retry path can pick them up.
const STUCK_IN_FLIGHT_MS = 5 * 60_000;

const SUPPORTED_EVENT_TYPES = ["extraction.completed"] as const;
export type WebhookEventType = (typeof SUPPORTED_EVENT_TYPES)[number];

export function isSupportedEventType(v: unknown): v is WebhookEventType {
  return typeof v === "string" && (SUPPORTED_EVENT_TYPES as readonly string[]).includes(v);
}

export function generateSigningSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("base64url")}`;
}

/**
 * Construct the value of the `X-PdfJson-Signature` header.
 * Format: `t=<unix_seconds>,v1=<hex_hmac_sha256(t.body)>`
 */
export function signPayload(secret: string, body: string, timestampS: number): string {
  const signed = `${timestampS}.${body}`;
  const v1 = crypto.createHmac("sha256", secret).update(signed).digest("hex");
  return `t=${timestampS},v1=${v1}`;
}

/**
 * Verify a signature header against the raw body. Used by the docs
 * snippets and exported so we can unit test the recipe.
 */
export function verifySignature(opts: {
  secret: string;
  body: string;
  header: string;
  toleranceS?: number;
  nowS?: number;
}): boolean {
  const tolerance = opts.toleranceS ?? SIGNATURE_TOLERANCE_S;
  const now = opts.nowS ?? Math.floor(Date.now() / 1000);
  const parts = Object.fromEntries(
    opts.header.split(",").map((p) => {
      const [k, v] = p.split("=");
      return [k?.trim() ?? "", v?.trim() ?? ""];
    }),
  );
  const t = Number(parts["t"]);
  const v1 = parts["v1"];
  if (!Number.isFinite(t) || !v1) return false;
  if (Math.abs(now - t) > tolerance) return false;
  const expected = crypto
    .createHmac("sha256", opts.secret)
    .update(`${t}.${opts.body}`)
    .digest("hex");
  if (expected.length !== v1.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}

interface EnqueueOpts {
  userId: string;
  eventType: WebhookEventType;
  data: Record<string, unknown>;
  /** Pinned event id used as the body's `id`. Auto-generated if absent. */
  eventId?: string;
}

/**
 * Fan an event out to every enabled, non-deleted endpoint of `userId` that
 * subscribes to `eventType`. Each delivery row starts `pending` with
 * `nextAttemptAt = now`, so the worker picks it up on the next tick.
 */
export async function enqueueWebhookEvent(opts: EnqueueOpts): Promise<number> {
  const endpoints = await db
    .select()
    .from(webhookEndpointsTable)
    .where(
      and(
        eq(webhookEndpointsTable.userId, opts.userId),
        eq(webhookEndpointsTable.enabled, true),
        isNull(webhookEndpointsTable.deletedAt),
      ),
    );
  const matching = endpoints.filter((e) =>
    (e.eventTypes as string[]).includes(opts.eventType),
  );
  if (matching.length === 0) return 0;

  const eventId = opts.eventId ?? newId("evt");
  const createdAt = new Date();
  const body = JSON.stringify({
    id: eventId,
    type: opts.eventType,
    createdAt: createdAt.toISOString(),
    data: opts.data,
  });

  await db.insert(webhookDeliveriesTable).values(
    matching.map((e) => ({
      id: newId("whd"),
      endpointId: e.id,
      userId: opts.userId,
      eventId,
      eventType: opts.eventType,
      payload: body,
      status: "pending",
      attempt: 0,
      nextAttemptAt: createdAt,
    })),
  );
  return matching.length;
}

/** Re-enqueue an existing delivery (manual replay from the dashboard). */
export async function replayDelivery(
  deliveryId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .update(webhookDeliveriesTable)
    .set({ status: "pending", attempt: 0, nextAttemptAt: new Date() })
    .where(
      and(
        eq(webhookDeliveriesTable.id, deliveryId),
        eq(webhookDeliveriesTable.userId, userId),
      ),
    )
    .returning();
  return Boolean(row);
}

async function deliverOne(
  delivery: typeof webhookDeliveriesTable.$inferSelect,
  endpoint: WebhookEndpoint,
): Promise<void> {
  const attempt = delivery.attempt + 1;
  const now = new Date();
  const tsS = Math.floor(now.getTime() / 1000);
  const sig = signPayload(endpoint.secret, delivery.payload, tsS);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
  let responseCode: number | null = null;
  let responseBodyTrunc: string | null = null;
  let errorMsg: string | null = null;
  try {
    const res = await fetch(endpoint.url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "pdf-to-json-api-webhooks/1",
        "X-PdfJson-Signature": sig,
        "X-PdfJson-Event": delivery.eventType,
        "X-PdfJson-Event-Id": delivery.eventId,
        "X-PdfJson-Delivery": delivery.id,
        "X-PdfJson-Attempt": String(attempt),
      },
      body: delivery.payload,
    });
    responseCode = res.status;
    const text = await res.text().catch(() => "");
    responseBodyTrunc = text.slice(0, 2_000);
  } catch (err) {
    errorMsg = err instanceof Error ? err.message.slice(0, 500) : String(err);
  } finally {
    clearTimeout(timer);
  }

  const ok = responseCode !== null && responseCode >= 200 && responseCode < 300;

  if (ok) {
    await db.transaction(async (tx) => {
      await tx
        .update(webhookDeliveriesTable)
        .set({
          status: "success",
          attempt,
          deliveredAt: now,
          lastResponseCode: responseCode,
          lastResponseBody: responseBodyTrunc,
          lastError: null,
        })
        .where(eq(webhookDeliveriesTable.id, delivery.id));
      await tx
        .update(webhookEndpointsTable)
        .set({ consecutiveFailures: 0, lastDeliveredAt: now })
        .where(eq(webhookEndpointsTable.id, endpoint.id));
    });
    return;
  }

  // Failure path: schedule next retry or mark dead.
  const nextDelay = nextRetryDelayMs(attempt);
  const dead = nextDelay === null;
  const nextAt = new Date(now.getTime() + (nextDelay ?? 0));

  await db.transaction(async (tx) => {
    await tx
      .update(webhookDeliveriesTable)
      .set({
        status: dead ? "dead" : "failed",
        attempt,
        nextAttemptAt: nextAt,
        lastResponseCode: responseCode,
        lastResponseBody: responseBodyTrunc,
        lastError: errorMsg,
      })
      .where(eq(webhookDeliveriesTable.id, delivery.id));
    await tx
      .update(webhookEndpointsTable)
      .set({
        consecutiveFailures: sql`${webhookEndpointsTable.consecutiveFailures} + 1`,
        lastErrorAt: now,
      })
      .where(eq(webhookEndpointsTable.id, endpoint.id));
  });
}

/**
 * One worker tick. Atomically claims up to WORKER_BATCH due rows by flipping
 * them to `in_flight` so concurrent ticks (or future horizontally-scaled
 * workers) don't double-deliver.
 */
async function workerTick(): Promise<void> {
  const now = new Date();

  // Sweep orphaned `in_flight` rows whose worker died mid-delivery (process
  // crash / SIGKILL / deploy mid-tick). We use a lease pattern: the claim
  // step below pushes `nextAttemptAt` to `now + STUCK_IN_FLIGHT_MS`, so any
  // row still `in_flight` once that timestamp has passed is presumed
  // orphaned. Reset to `failed` so the normal claim path picks it up on the
  // next tick. (The lease overwrites the "due at" temporarily, but
  // markSuccess / markFailure always rewrites it before the row leaves
  // in_flight, so legitimate retry timing is unaffected.)
  await db
    .update(webhookDeliveriesTable)
    .set({ status: "failed", lastError: "Worker crashed mid-delivery" })
    .where(
      and(
        eq(webhookDeliveriesTable.status, "in_flight"),
        lte(webhookDeliveriesTable.nextAttemptAt, now),
      ),
    );

  // Atomically claim due rows. The status filter excludes `success`, `dead`,
  // and rows already `in_flight`. We extend the lease by setting
  // `nextAttemptAt` to a future time — any worker that crashes leaves the
  // row claimed only until the lease expires.
  const leaseUntil = new Date(now.getTime() + STUCK_IN_FLIGHT_MS);
  const claimed = await db
    .update(webhookDeliveriesTable)
    .set({ status: "in_flight", nextAttemptAt: leaseUntil })
    .where(
      and(
        or(
          eq(webhookDeliveriesTable.status, "pending"),
          eq(webhookDeliveriesTable.status, "failed"),
        ),
        lte(webhookDeliveriesTable.nextAttemptAt, now),
      ),
    )
    .returning();

  if (claimed.length === 0) return;

  // Cap concurrency by slicing — one tick processes at most WORKER_BATCH.
  // Anything beyond stays `in_flight` momentarily but we re-claim them on
  // the next tick if they're somehow stuck (recovery handled by the stuck
  // sweep below).
  const batch = claimed.slice(0, WORKER_BATCH);
  const overflow = claimed.slice(WORKER_BATCH);
  if (overflow.length > 0) {
    // Release overflow back to `pending` so the next tick can pick them up.
    await Promise.all(
      overflow.map((d) =>
        db
          .update(webhookDeliveriesTable)
          .set({ status: "pending" })
          .where(eq(webhookDeliveriesTable.id, d.id)),
      ),
    );
  }

  const endpointIds = Array.from(new Set(batch.map((d) => d.endpointId)));
  const endpoints = await db
    .select()
    .from(webhookEndpointsTable)
    .where(or(...endpointIds.map((id) => eq(webhookEndpointsTable.id, id))));
  const endpointById = new Map(endpoints.map((e) => [e.id, e] as const));

  await Promise.allSettled(
    batch.map(async (d) => {
      const ep = endpointById.get(d.endpointId);
      if (!ep || ep.deletedAt || !ep.enabled) {
        // Endpoint vanished or was disabled mid-flight — drop the delivery.
        await db
          .update(webhookDeliveriesTable)
          .set({ status: "dead", lastError: "Endpoint disabled or deleted" })
          .where(eq(webhookDeliveriesTable.id, d.id));
        return;
      }
      try {
        await deliverOne(d, ep);
      } catch (err) {
        logger.error({ err, deliveryId: d.id }, "Webhook delivery crashed");
        // Reset status so next tick can retry.
        await db
          .update(webhookDeliveriesTable)
          .set({ status: "failed", lastError: String(err).slice(0, 500) })
          .where(eq(webhookDeliveriesTable.id, d.id));
      }
    }),
  );
}

let workerHandle: NodeJS.Timeout | null = null;
let ticking = false;

export function startWebhookWorker(): void {
  if (workerHandle) return;
  if (process.env["WEBHOOK_WORKER_DISABLED"] === "1") {
    logger.info("Webhook worker disabled via WEBHOOK_WORKER_DISABLED");
    return;
  }
  workerHandle = setInterval(() => {
    if (ticking) return;
    ticking = true;
    workerTick()
      .catch((err) => logger.error({ err }, "Webhook worker tick failed"))
      .finally(() => {
        ticking = false;
      });
  }, WORKER_INTERVAL_MS);
  // Don't keep the event loop alive on shutdown.
  workerHandle.unref?.();
  logger.info({ intervalMs: WORKER_INTERVAL_MS }, "Webhook worker started");
}

export function stopWebhookWorker(): void {
  if (workerHandle) {
    clearInterval(workerHandle);
    workerHandle = null;
  }
}
