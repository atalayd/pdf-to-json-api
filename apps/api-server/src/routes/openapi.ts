import { Router, type IRouter } from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import { logger } from "../lib/logger";

function loadOpenApiSpec(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "../../lib/api-spec/openapi.yaml"),
    path.resolve(process.cwd(), "lib/api-spec/openapi.yaml"),
  ];
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, "utf8");
    } catch {
      // try next
    }
  }
  logger.warn(
    { candidates },
    "Could not load openapi.yaml; /api/openapi.yaml will return 503",
  );
  return null;
}

const openapiSpec = loadOpenApiSpec();

const router: IRouter = Router();

router.get("/openapi.yaml", (_req, res) => {
  if (!openapiSpec) {
    res.status(503).type("text/plain").send("OpenAPI spec unavailable");
    return;
  }
  res.setHeader("Content-Type", "application/yaml; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pdf-to-json-api-openapi.yaml"',
  );
  res.setHeader("Cache-Control", "public, max-age=300");
  res.send(openapiSpec);
});

export default router;
