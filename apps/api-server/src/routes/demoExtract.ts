import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { extractFromPdf, MockModeFileError } from "../lib/extract";
import { newId } from "../lib/apiKey";
import { getSchema } from "../lib/schemas";
import { demoStore } from "../lib/demoStore";
import { checkIpRateLimit } from "../lib/ipRateLimit";
import { detectSample } from "../lib/samples";
import { runtimeMode } from "../lib/runtime";

const MAX_BYTES = 2 * 1024 * 1024; // demo runs are tiny on purpose
const DEMO_PER_HOUR = 3;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

const router: IRouter = Router();

function uploadWithErrorHandling(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  upload.single("file")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res
          .status(413)
          .json({ error: "Demo files are limited to 2 MB." });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.code}` });
      return;
    }
    res.status(400).json({ error: "Upload failed" });
  });
}

/**
 * POST /api/demo/extract
 *
 * Public, no-auth. With a real model it is IP-rate-limited (3/hour) and the
 * schema is forced to the shipped "invoice" schema so nobody can grind
 * arbitrary extractions for free. The three sample PDFs use their own schema.
 * The mock model costs nothing, so it is not rate limited. Result is stored in an in-process LRU/TTL
 * cache so the caller can deep-link via /api/demo/result/:id (powering
 * the "Share this result" viral loop on the landing page).
 *
 * Why no DB write: demo extractions are anonymous and throwaway; persisting
 * them would muddy per-user analytics and let strangers spam authenticated
 * users' extraction history. Trade-off documented in lib/demoStore.ts.
 */
router.post(
  "/demo/extract",
  uploadWithErrorHandling,
  async (req: Request, res: Response): Promise<void> => {
    // Burst === perHour so an honest visitor can try 2-3 PDFs back-to-back
    // (the common pattern when comparing the demo against their own files).
    // Tokens then refill at perHour/60 per minute, so abuse is still bounded.
    if (runtimeMode().model === "openai") {
      const rl = checkIpRateLimit(req, { perHour: DEMO_PER_HOUR, burst: DEMO_PER_HOUR });
      res.setHeader("X-RateLimit-Limit", String(DEMO_PER_HOUR));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      if (!rl.ok) {
        res.setHeader("Retry-After", String(rl.retryAfterSeconds));
        res.status(429).json({
          error: `Demo limit reached (${DEMO_PER_HOUR} an hour from your IP). Try again later or sign in.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        });
        return;
      }
    }

    if (!req.file) {
      res.status(400).json({ error: "Send a multipart upload with field 'file' (PDF)." });
      return;
    }
    if (req.file.mimetype && !req.file.mimetype.includes("pdf")) {
      res.status(415).json({ error: "Only PDF uploads are supported." });
      return;
    }

    const fileBase64 = req.file.buffer.toString("base64");
    const sample = detectSample(fileBase64);
    const schemaEntry = getSchema(sample?.schemaName ?? "invoice");
    if (!schemaEntry) {
      // Defensive: shouldn't happen — the invoice schema is always shipped.
      res.status(500).json({ error: "Demo schema not available" });
      return;
    }

    try {
      const out = await extractFromPdf({
        filename: req.file.originalname || "demo.pdf",
        fileBase64,
        documentType: sample?.documentType ?? "invoice",
        schemaJson: schemaEntry.schema,
      });

      const id = newId("demo");
      const stored = {
        id,
        filename: req.file.originalname || "demo.pdf",
        documentType: out.detectedDocumentType ?? sample?.documentType ?? "invoice",
        pages: out.pages,
        latencyMs: out.latencyMs,
        data: out.result,
        schemaName: schemaEntry.name,
        schemaValid: out.schemaValid,
        validationErrors: out.validationErrors,
        createdAt: Date.now(),
      };
      demoStore.set(stored);
      res.json({
        id,
        documentType: stored.documentType,
        pages: stored.pages,
        latencyMs: stored.latencyMs,
        data: stored.data,
        schemaName: stored.schemaName,
        schemaValid: stored.schemaValid,
        validationErrors: stored.validationErrors,
        retryCount: out.retryCount,
        attempts: out.attempts.map(({ data: _data, ...rest }) => rest),
        model: out.model,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      req.log.error({ err }, "demo extract failed");
      res.status(err instanceof MockModeFileError ? 422 : 500).json({
        error: err instanceof MockModeFileError ? message : `Extraction failed: ${message}`,
      });
    }
  },
);

/**
 * GET /api/demo/result/:id
 *
 * Returns the cached demo extraction so a recipient of a shared link can
 * see it without authenticating. Returns 404 once the entry has expired or
 * been LRU-evicted.
 */
router.get("/demo/result/:id", (req, res) => {
  const hit = demoStore.get(req.params.id);
  if (!hit) {
    res.status(404).json({ error: "Demo result not found or expired (24h TTL)" });
    return;
  }
  res.json(hit);
});

export default router;
