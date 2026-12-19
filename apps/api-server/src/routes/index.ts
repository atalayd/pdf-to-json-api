import { Router, type IRouter } from "express";
import healthRouter from "./health";
import meRouter from "./me";
import keysRouter from "./keys";
import usageRouter from "./usage";
import extractionsRouter from "./extractions";
import playgroundRouter from "./playground";
import billingRouter from "./billing";
import notificationsRouter from "./notifications";
import publicExtractRouter from "./publicExtract";
import schemasRouter from "./schemas";
import savedSchemasRouter from "./savedSchemas";
import demoExtractRouter from "./demoExtract";
import reviewsRouter from "./reviews";
import openapiRouter from "./openapi";
import webhooksRouter from "./webhooks";
import adminRouter from "./admin";
import promoRouter from "./promo";
import metaRouter from "./meta";

const router: IRouter = Router();

router.use(healthRouter);
router.use(metaRouter);
router.use(meRouter);
router.use(keysRouter);
router.use(usageRouter);
router.use(extractionsRouter);
router.use(playgroundRouter);
router.use(billingRouter);
router.use(notificationsRouter);
router.use(publicExtractRouter);
// IMPORTANT: savedSchemasRouter MUST be mounted before schemasRouter.
// schemasRouter exposes `GET /schemas/:name` (template lookup) which would
// otherwise swallow `GET /schemas/saved` (the saved-schemas list) and the
// nested `/schemas/saved/...` routes, returning "Unknown schema: saved".
router.use(savedSchemasRouter);
router.use(schemasRouter);
router.use(demoExtractRouter);
router.use(reviewsRouter);
router.use(openapiRouter);
router.use(webhooksRouter);
router.use(adminRouter);
router.use(promoRouter);

export default router;
