import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { and, eq, gte, sql } from "drizzle-orm";
import {
  db,
  apiKeysTable,
  extractionsTable,
  usageEventsTable,
  usersTable,
} from "@workspace/db";
import { extractFromPdf, MockModeFileError } from "../lib/extract";
import { pipelineEvents, recordEvents } from "../lib/events";
import { hashApiKey, newId } from "../lib/apiKey";
import { ensureCanExtract, chargeCredits } from "../lib/credits";
import { checkRateLimit } from "../lib/rateLimit";
import { reportExtractionMeterEvent } from "../lib/stripeClient";
import { fireAutoTopupCheck } from "../lib/autoTopup";
import { startOfUtcMonth, secondsUntilNextUtcMonth } from "../lib/limits";
import { decideFailedValidationBilling } from "../lib/schemaPolicy";
import { shouldRouteToReview } from "../lib/review";
import { enqueueWebhookEvent } from "../lib/webhooks";

const DEFAULT_BURST = 10;
const MAX_BYTES = 10 * 1024 * 1024;

const router: IRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

type KeyRow = typeof apiKeysTable.$inferSelect;

interface AuthedRequest extends Request {
  apiKey?: KeyRow;
}

async function logFailureFor(
  keyRow: KeyRow,
  message: string,
  file?: { name?: string | null; documentType?: string | null },
): Promise<void> {
  await db.insert(extractionsTable).values({
    id: newId("ext"),
    userId: keyRow.userId,
    apiKeyId: keyRow.id,
    source: "api",
    status: "error",
    filename: file?.name ?? null,
    documentType: file?.documentType ?? null,
    pages: 0,
    latencyMs: 0,
    costCents: 0,
    inputTokens: 0,
    outputTokens: 0,
    errorMessage: message,
  });
}

// 1) Authenticate Bearer key BEFORE any body/file parsing.
async function requireBearerKey(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const auth = req.headers.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match || !match[1]) {
    res
      .status(401)
      .json({ error: "Missing Bearer token. Use Authorization: Bearer <key>" });
    return;
  }
  const secret = match[1].trim();
  const hash = hashApiKey(secret);

  const [keyRow] = await db
    .select()
    .from(apiKeysTable)
    .where(eq(apiKeysTable.keyHash, hash))
    .limit(1);

  if (!keyRow || keyRow.revokedAt) {
    res.status(401).json({ error: "Invalid or revoked API key" });
    return;
  }

  req.apiKey = keyRow;
  next();
}

// 2) Per-key rate limit + monthly cap (still pre-multer so we don't burn memory for spammers).
async function enforceKeyLimits(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const keyRow = req.apiKey!;
  const perMinute = keyRow.rateLimitPerMin > 0 ? keyRow.rateLimitPerMin : 60;
  const burst = Math.max(DEFAULT_BURST, Math.ceil(perMinute / 6));
  const rl = checkRateLimit(`key:${keyRow.id}`, { perMinute, burst });
  res.setHeader("X-RateLimit-Limit", String(perMinute));
  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.ok) {
    res.setHeader("Retry-After", String(rl.retryAfterSeconds));
    await logFailureFor(
      keyRow,
      `Rate limit exceeded (retry in ${rl.retryAfterSeconds}s)`,
    );
    res.status(429).json({
      error: `Rate limit exceeded (${perMinute}/min). Try again in ${rl.retryAfterSeconds}s.`,
      retryAfterSeconds: rl.retryAfterSeconds,
      reason: "rate_limit",
    });
    return;
  }

  if (typeof keyRow.monthlyCap === "number" && keyRow.monthlyCap > 0) {
    const now = new Date();
    const monthStart = startOfUtcMonth(now);
    const [usage] = await db
      .select({
        used: sql<number>`coalesce(count(*), 0)::int`,
      })
      .from(extractionsTable)
      .where(
        and(
          eq(extractionsTable.apiKeyId, keyRow.id),
          eq(extractionsTable.status, "success"),
          gte(extractionsTable.createdAt, monthStart),
        ),
      );
    const used = usage?.used ?? 0;
    res.setHeader("X-MonthlyCap-Limit", String(keyRow.monthlyCap));
    res.setHeader(
      "X-MonthlyCap-Remaining",
      String(Math.max(0, keyRow.monthlyCap - used)),
    );
    if (used >= keyRow.monthlyCap) {
      const retry = secondsUntilNextUtcMonth(now);
      res.setHeader("Retry-After", String(retry));
      await logFailureFor(
        keyRow,
        `Monthly extraction cap reached (${used}/${keyRow.monthlyCap})`,
      );
      res.status(429).json({
        error: `Monthly extraction cap reached (${used}/${keyRow.monthlyCap}). Resets at the start of next month.`,
        retryAfterSeconds: retry,
        reason: "monthly_cap",
      });
      return;
    }
  }

  next();
}

// 3) Multer with explicit error handling — only runs after auth + rate-limit.
function uploadWithErrorHandling(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  const isMultipart = (req.headers["content-type"] ?? "").includes(
    "multipart/form-data",
  );
  if (!isMultipart) {
    next();
    return;
  }
  upload.single("file")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    const keyRow = req.apiKey!;
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        void logFailureFor(keyRow, "File too large (max 10 MB)").finally(() => {
          res.status(413).json({ error: "File too large (max 10 MB)" });
        });
        return;
      }
      if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
        void logFailureFor(keyRow, `Multipart error: ${err.code}`).finally(() => {
          res.status(400).json({ error: `Upload error: ${err.code}` });
        });
        return;
      }
      void logFailureFor(keyRow, `Multipart error: ${err.code}`).finally(() => {
        res.status(400).json({ error: `Upload error: ${err.code}` });
      });
      return;
    }
    const message = err instanceof Error ? err.message : "Upload failed";
    void logFailureFor(keyRow, `Upload failed: ${message}`).finally(() => {
      res.status(400).json({ error: "Upload failed" });
    });
  });
}

// Public Bearer-authenticated endpoint: POST /api/v1/extract
// Accepts either:
//   1) multipart/form-data with field "file" (PDF) and optional fields documentType, schema
//   2) application/json with { filename, fileBase64, documentType?, schemaJson? }
router.post(
  "/v1/extract",
  requireBearerKey,
  enforceKeyLimits,
  uploadWithErrorHandling,
  async (req: AuthedRequest, res): Promise<void> => {
    const keyRow = req.apiKey!;
    const logFailure = (
      message: string,
      file?: { name?: string | null; documentType?: string | null },
    ) => logFailureFor(keyRow, message, file);

    let filename: string | undefined;
    let fileBase64: string | undefined;
    let documentType: string | undefined;
    let schemaJson: Record<string, unknown> | undefined;

    if (req.file) {
      if (req.file.mimetype && !req.file.mimetype.includes("pdf")) {
        await logFailure("Unsupported media type (PDF required)", {
          name: req.file.originalname ?? null,
        });
        res.status(415).json({ error: "Only PDF uploads are supported" });
        return;
      }
      filename = req.file.originalname || "upload.pdf";
      fileBase64 = req.file.buffer.toString("base64");
      const dt = req.body?.documentType;
      if (typeof dt === "string") documentType = dt;
      const schemaRaw = req.body?.schema ?? req.body?.schemaJson;
      if (typeof schemaRaw === "string" && schemaRaw.trim()) {
        try {
          schemaJson = JSON.parse(schemaRaw);
        } catch {
          await logFailure("Invalid schema JSON", {
            name: filename,
            documentType: documentType ?? null,
          });
          res.status(400).json({ error: "schema must be valid JSON" });
          return;
        }
      } else if (schemaRaw && typeof schemaRaw === "object") {
        schemaJson = schemaRaw as Record<string, unknown>;
      }
    } else {
      const body = req.body ?? {};
      if (typeof body.filename !== "string" || typeof body.fileBase64 !== "string") {
        await logFailure(
          "Missing file (need multipart 'file' or JSON {filename, fileBase64})",
        );
        res.status(400).json({
          error:
            "Send a multipart upload with field 'file' (PDF), or JSON with { filename, fileBase64 }.",
        });
        return;
      }
      filename = body.filename;
      fileBase64 = body.fileBase64;
      if (typeof body.documentType === "string") documentType = body.documentType;
      if (body.schemaJson && typeof body.schemaJson === "object")
        schemaJson = body.schemaJson;
      // base64 is ~4/3 of raw bytes; allow ~10MB raw.
      if (fileBase64!.length > Math.ceil((MAX_BYTES * 4) / 3)) {
        await logFailure("File too large (max 10 MB)", {
          name: filename ?? null,
          documentType: documentType ?? null,
        });
        res.status(413).json({ error: "File too large (max 10 MB)" });
        return;
      }
    }

    const guard = await ensureCanExtract(keyRow.userId);
    if (!guard.ok) {
      await logFailure("Insufficient credits at request time", {
        name: filename ?? null,
        documentType: documentType ?? null,
      });
      res.status(402).json({
        error: "Insufficient credits. Add credits on the Billing page to continue.",
        balanceCents: guard.balanceCents,
      });
      return;
    }

    const id = newId("ext");
    try {
      const out = await extractFromPdf({
        filename: filename!,
        fileBase64: fileBase64!,
        documentType,
        schemaJson,
      });

      // HITL routing (Sprint 7): if this key opted in, schema-failed
      // results land in the review queue instead of the zero-bill path.
      // We do not charge here — billing happens on reviewer approval at
      // a multiplier of the original cost.
      const routeToReview = shouldRouteToReview(keyRow, out);

      // Schema-guarantee billing policy: zero-bill validation failures, but
      // gated by a daily fail-quota per API key to prevent COGS abuse via
      // deliberately impossible schemas. Bypassed when the extraction is
      // queued for review (no charge until reviewer decides).
      let billedCents = out.costCents;
      let billingPolicyReason: "fail_quota_exceeded" | null = null;
      if (routeToReview) {
        billedCents = 0;
      } else if (out.schemaValid === false) {
        const policy = await decideFailedValidationBilling({
          userId: keyRow.userId,
          apiKeyId: keyRow.id,
        });
        if (policy.shouldBill) {
          billingPolicyReason = policy.reason;
        } else {
          billedCents = 0;
        }
      }

      const charged = await chargeCredits(keyRow.userId, billedCents);
      if (!charged) {
        await db.insert(extractionsTable).values({
          id,
          userId: keyRow.userId,
          apiKeyId: keyRow.id,
          source: "api",
          status: "error",
          filename,
          documentType: out.detectedDocumentType ?? documentType ?? null,
          pages: out.pages,
          latencyMs: out.latencyMs,
          costCents: 0,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          schemaJson: schemaJson ?? null,
          errorMessage: "Insufficient credits at billing time",
        });
        res.status(402).json({ error: "Insufficient credits." });
        return;
      }

      await db.insert(extractionsTable).values({
        id,
        userId: keyRow.userId,
        apiKeyId: keyRow.id,
        source: "api",
        status: "success",
        filename,
        documentType: out.detectedDocumentType ?? documentType ?? null,
        pages: out.pages,
        latencyMs: out.latencyMs,
        costCents: billedCents,
        modelCostCents: out.costCents,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        schemaJson: schemaJson ?? null,
        resultJson: out.result ?? null,
        schemaValid: out.schemaValid,
        validationErrors: out.validationErrors,
        retryCount: out.retryCount,
        reviewStatus: routeToReview ? "pending" : null,
      });
      await recordEvents(
        id,
        pipelineEvents({
          filename: filename ?? "upload.pdf",
          source: "api",
          out,
          routedToReview: routeToReview,
          billedCents,
        }),
      );
      await db.insert(usageEventsTable).values({
        id: newId("ue"),
        userId: keyRow.userId,
        apiKeyId: keyRow.id,
        extractionId: id,
        source: "api",
        costCents: billedCents,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        pages: out.pages,
      });
      await db
        .update(apiKeysTable)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeysTable.id, keyRow.id));

      const [u] = await db
        .select({ stripeCustomerId: usersTable.stripeCustomerId })
        .from(usersTable)
        .where(eq(usersTable.id, keyRow.userId))
        .limit(1);
      await reportExtractionMeterEvent({
        stripeCustomerId: u?.stripeCustomerId ?? null,
        pages: out.pages,
        costCents: billedCents,
        extractionId: id,
      });

      fireAutoTopupCheck(keyRow.userId);

      // Outbound webhook: only fire when the extraction has reached a
      // terminal state for the customer. HITL-routed extractions are NOT
      // terminal here — they fire from the reviewer-approval path instead.
      if (!routeToReview) {
        void enqueueWebhookEvent({
          userId: keyRow.userId,
          eventType: "extraction.completed",
          data: {
            extraction: {
              id,
              status: "success",
              source: "api",
              filename: filename ?? null,
              documentType: out.detectedDocumentType ?? documentType ?? null,
              pages: out.pages,
              latencyMs: out.latencyMs,
              costCents: billedCents,
              schemaValid: out.schemaValid,
              validationErrors: out.validationErrors,
              retryCount: out.retryCount,
              reviewStatus: null,
              result: out.result,
            },
          },
        }).catch((err) => req.log.error({ err }, "webhook enqueue failed"));
      }

      // Schema-guarantee: surface schemaValid + validationErrors on every response.
      // When schemaValid === false, costCents is normally 0 — unless the daily
      // free-fail quota has been exceeded (anti-abuse), in which case the
      // response is billed and X-Schema-Validation reports "invalid_billed".
      const responseHeaderValue = routeToReview
        ? "queued_for_review"
        : out.schemaValid === true
          ? "valid"
          : out.schemaValid === false
            ? billingPolicyReason === "fail_quota_exceeded"
              ? "invalid_billed"
              : "invalid"
            : "skipped";
      res.setHeader("X-Schema-Validation", responseHeaderValue);
      if (routeToReview) {
        res.setHeader("X-Review-Status", "pending");
      }
      res.json({
        id,
        documentType: out.detectedDocumentType ?? documentType ?? null,
        pages: out.pages,
        latencyMs: out.latencyMs,
        costCents: billedCents,
        data: out.result,
        schemaValid: out.schemaValid,
        validationErrors: out.validationErrors,
        retryCount: out.retryCount,
        reviewStatus: routeToReview ? "pending" : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      req.log.error({ err }, "public extract failed");
      await db.insert(extractionsTable).values({
        id,
        userId: keyRow.userId,
        apiKeyId: keyRow.id,
        source: "api",
        status: "error",
        filename,
        documentType: documentType ?? null,
        pages: 0,
        latencyMs: 0,
        costCents: 0,
        inputTokens: 0,
        outputTokens: 0,
        schemaJson: schemaJson ?? null,
        errorMessage: message,
      });
      await recordEvents(id, [
        { step: "received", detail: { filename: filename ?? null, source: "api" } },
        { step: "failed", detail: { error: message } },
      ]);
      if (err instanceof MockModeFileError) {
        res.status(422).json({ error: message, extractionId: id });
        return;
      }
      res.status(500).json({
        error: "Extraction failed. Please retry.",
        extractionId: id,
      });
    }
  },
);

export default router;
