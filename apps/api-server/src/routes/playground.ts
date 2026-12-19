import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, extractionsTable, usageEventsTable, usersTable } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { extractFromPdf } from "../lib/extract";
import { newId } from "../lib/apiKey";
import { ensureCanExtract, chargeCredits } from "../lib/credits";
import { reportExtractionMeterEvent } from "../lib/stripeClient";
import { fireAutoTopupCheck } from "../lib/autoTopup";
import { pipelineEvents, recordEvents } from "../lib/events";

const router: IRouter = Router();

router.post(
  "/playground/extract",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const { filename, fileBase64, documentType, schemaJson } = req.body ?? {};
    if (typeof filename !== "string" || typeof fileBase64 !== "string") {
      res.status(400).json({ error: "filename and fileBase64 are required strings" });
      return;
    }
    if (fileBase64.length > 14 * 1024 * 1024) {
      res.status(413).json({ error: "File too large (max ~10 MB)" });
      return;
    }

    const guard = await ensureCanExtract(userId);
    if (!guard.ok) {
      res.status(402).json({
        error: "Not enough credit. Add credit on the Billing page to continue.",
        balanceCents: guard.balanceCents,
      });
      return;
    }

    const id = newId("ext");
    try {
      const out = await extractFromPdf({ filename, fileBase64, documentType, schemaJson });

      // A document that still fails the schema after the retry goes to the
      // review queue instead of back to the caller as a failure. Nothing is
      // billed until a reviewer approves it.
      const routeToReview = out.schemaValid === false;

      const billedCents = routeToReview ? 0 : out.costCents;

      const charged = await chargeCredits(userId, billedCents);
      if (!charged) {
        await db.insert(extractionsTable).values({
          id,
          userId,
          source: "playground",
          status: "error",
          filename,
          documentType: out.detectedDocumentType ?? documentType ?? null,
          pages: out.pages,
          latencyMs: out.latencyMs,
          costCents: 0,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          schemaJson: schemaJson ?? null,
          errorMessage: "Not enough credit at billing time",
        });
        res.status(402).json({
          error: "Not enough credit. Add credit on the Billing page to continue.",
        });
        return;
      }

      await db.insert(extractionsTable).values({
        id,
        userId,
        source: "playground",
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
        pipelineEvents({ filename, source: "playground", out, routedToReview: routeToReview, billedCents }),
      );
      await db.insert(usageEventsTable).values({
        id: newId("ue"),
        userId,
        extractionId: id,
        source: "playground",
        costCents: billedCents,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        pages: out.pages,
      });

      const [u] = await db
        .select({ stripeCustomerId: usersTable.stripeCustomerId })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1);
      await reportExtractionMeterEvent({
        stripeCustomerId: u?.stripeCustomerId ?? null,
        pages: out.pages,
        costCents: billedCents,
        extractionId: id,
      });

      fireAutoTopupCheck(userId);

      res.json({
        id,
        status: "success",
        documentType: out.detectedDocumentType ?? documentType ?? null,
        pages: out.pages,
        latencyMs: out.latencyMs,
        costCents: billedCents,
        result: out.result,
        errorMessage: null,
        schemaValid: out.schemaValid,
        validationErrors: out.validationErrors,
        retryCount: out.retryCount,
        reviewStatus: routeToReview ? "pending" : null,
        model: out.model,
        attempts: out.attempts,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      req.log.error({ err }, "playground extract failed");
      await db.insert(extractionsTable).values({
        id,
        userId,
        source: "playground",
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
        { step: "received", detail: { filename, source: "playground" } },
        { step: "failed", detail: { error: message } },
      ]);
      res.status(200).json({
        id,
        status: "error",
        documentType: documentType ?? null,
        pages: 0,
        latencyMs: 0,
        costCents: 0,
        result: null,
        errorMessage: message,
        attempts: [],
      });
    }
  },
);

export default router;
