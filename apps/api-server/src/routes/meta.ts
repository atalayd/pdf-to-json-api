import { readFile } from "node:fs/promises";
import { Router, type IRouter } from "express";
import { dbKind } from "@workspace/db";
import { runtimeMode } from "../lib/runtime";
import { SAMPLES, getSample, samplePath } from "../lib/samples";

const router: IRouter = Router();

router.get("/config", (_req, res) => {
  res.json({ ...runtimeMode(), database: dbKind });
});

router.get("/samples", (_req, res) => {
  res.json(SAMPLES);
});

router.get("/samples/:id/pdf", async (req, res): Promise<void> => {
  const sample = getSample(req.params.id);
  if (!sample) {
    res.status(404).json({ error: `Unknown sample: ${req.params.id}` });
    return;
  }
  const bytes = await readFile(samplePath(sample));
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${sample.filename}"`);
  res.send(bytes);
});

export default router;
