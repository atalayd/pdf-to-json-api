import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, savedSchemasTable, type SavedSchema } from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { newId } from "../lib/apiKey";
import { ensureCanExtract, chargeCredits } from "../lib/credits";
import { inferSchemaFromPdf } from "../lib/inferSchema";
import { runtimeMode } from "../lib/runtime";
import { isUniqueViolation } from "../lib/dbErrors";

const router: IRouter = Router();

const MAX_NAME_LEN = 80;
const MAX_DESC_LEN = 280;
// Hard cap on saved schemas per user — schemas are inlined in extraction
// requests so we don't want anyone hoarding thousands.
const MAX_SCHEMAS_PER_USER = 100;

function pickParam(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
}

function serialize(row: SavedSchema) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    schemaJson: row.schemaJson,
    isFavorite: row.isFavorite,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

router.get(
  "/schemas/saved",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const rows = await db
      .select()
      .from(savedSchemasTable)
      .where(eq(savedSchemasTable.userId, userId))
      .orderBy(
        desc(savedSchemasTable.isFavorite),
        desc(savedSchemasTable.updatedAt),
      );
    res.json(rows.map(serialize));
  },
);

router.post(
  "/schemas/saved",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const { name, description, schemaJson, isFavorite } = req.body ?? {};
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!trimmedName || trimmedName.length > MAX_NAME_LEN) {
      res.status(400).json({ error: "name required (1-80 chars)" });
      return;
    }
    if (
      schemaJson === undefined ||
      schemaJson === null ||
      typeof schemaJson !== "object"
    ) {
      res.status(400).json({ error: "schemaJson must be an object" });
      return;
    }
    if (typeof description === "string" && description.length > MAX_DESC_LEN) {
      res.status(400).json({ error: "description too long" });
      return;
    }

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(savedSchemasTable)
      .where(eq(savedSchemasTable.userId, userId));
    if (count >= MAX_SCHEMAS_PER_USER) {
      res
        .status(409)
        .json({ error: `Limit of ${MAX_SCHEMAS_PER_USER} saved schemas reached` });
      return;
    }

    try {
      const [row] = await db
        .insert(savedSchemasTable)
        .values({
          id: newId("sch"),
          userId,
          name: trimmedName,
          description: typeof description === "string" ? description : null,
          schemaJson,
          isFavorite: !!isFavorite,
        })
        .returning();
      res.status(201).json(serialize(row));
    } catch (err: unknown) {
      // Postgres unique violation on (userId, name).
      if (isUniqueViolation(err)) {
        res.status(409).json({ error: "A schema with that name already exists" });
        return;
      }
      throw err;
    }
  },
);

router.patch(
  "/schemas/saved/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const id = pickParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: "id required" });
      return;
    }

    const { name, description, schemaJson, isFavorite } = req.body ?? {};
    const patch: Partial<SavedSchema> = {};
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME_LEN) {
        res.status(400).json({ error: "name must be 1-80 chars" });
        return;
      }
      patch.name = name.trim();
    }
    if (description !== undefined) {
      if (description !== null && typeof description !== "string") {
        res.status(400).json({ error: "description must be string or null" });
        return;
      }
      if (typeof description === "string" && description.length > MAX_DESC_LEN) {
        res.status(400).json({ error: "description too long" });
        return;
      }
      patch.description = description ?? null;
    }
    if (schemaJson !== undefined) {
      if (schemaJson === null || typeof schemaJson !== "object") {
        res.status(400).json({ error: "schemaJson must be an object" });
        return;
      }
      patch.schemaJson = schemaJson;
    }
    if (isFavorite !== undefined) {
      patch.isFavorite = !!isFavorite;
    }
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: "no fields to update" });
      return;
    }
    patch.updatedAt = new Date();

    try {
      const [row] = await db
        .update(savedSchemasTable)
        .set(patch)
        .where(
          and(
            eq(savedSchemasTable.id, id),
            eq(savedSchemasTable.userId, userId),
          ),
        )
        .returning();
      if (!row) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      res.json(serialize(row));
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        res.status(409).json({ error: "A schema with that name already exists" });
        return;
      }
      throw err;
    }
  },
);

// Infer a JSON Schema from a sample PDF. Does NOT persist — returns the
// suggested schema so the frontend can pre-fill the editor dialog and let
// the user tweak it before saving. Charged like a normal extraction.
router.post(
  "/schemas/saved/infer",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const { filename, fileBase64 } = req.body ?? {};
    if (typeof filename !== "string" || typeof fileBase64 !== "string") {
      res
        .status(400)
        .json({ error: "filename and fileBase64 are required strings" });
      return;
    }
    if (fileBase64.length > 14 * 1024 * 1024) {
      res.status(413).json({ error: "File too large (max ~10 MB)" });
      return;
    }

    if (runtimeMode().model === "mock") {
      res.status(409).json({
        error: "Inferring a schema needs a real model. Set OPENAI_API_KEY to use it.",
      });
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

    try {
      const out = await inferSchemaFromPdf({ filename, fileBase64 });
      const charged = await chargeCredits(userId, out.costCents);
      if (!charged) {
        res.status(402).json({
          error: "Credit balance changed during inference. Please retry.",
        });
        return;
      }
      res.json({
        schemaJson: out.schemaJson,
        suggestedName: out.suggestedName,
        costCents: out.costCents,
        latencyMs: out.latencyMs,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Inference failed";
      res.status(502).json({ error: msg });
    }
  },
);

router.delete(
  "/schemas/saved/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = req.userId!;
    const id = pickParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: "id required" });
      return;
    }
    const result = await db
      .delete(savedSchemasTable)
      .where(
        and(
          eq(savedSchemasTable.id, id),
          eq(savedSchemasTable.userId, userId),
        ),
      )
      .returning({ id: savedSchemasTable.id });
    if (result.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  },
);

export default router;
