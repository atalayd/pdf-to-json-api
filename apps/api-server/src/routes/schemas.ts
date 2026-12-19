import { Router, type IRouter } from "express";
import { listSchemas, getSchema } from "../lib/schemas";

const router: IRouter = Router();

/**
 * GET /api/schemas — list every pre-built schema with name + title +
 * description (no schema body, keep the listing payload tiny).
 */
router.get("/schemas", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(listSchemas());
});

/**
 * GET /api/schemas/:name — full JSON Schema for one of the pre-built
 * targets (invoice / lease / receipt). Returned schemas are draft-2020-12
 * compatible and ready to paste into the playground or send via the
 * `schema` field on /v1/extract.
 */
router.get("/schemas/:name", (req, res) => {
  const entry = getSchema(req.params.name);
  if (!entry) {
    res.status(404).json({ error: `Unknown schema: ${req.params.name}` });
    return;
  }
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(entry);
});

export default router;
