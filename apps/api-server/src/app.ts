import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { logger } from "./lib/logger";
import { fromRoot, runtimeMode } from "./lib/runtime";
import router from "./routes";

const app: Express = express();

// Behind a reverse proxy, trust the first hop so `req.ip` is the visitor's
// address. The per-IP limit on the public demo endpoint depends on it.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

const isProduction = process.env["NODE_ENV"] === "production";
const allowedOrigins = (process.env["ALLOWED_ORIGINS"] ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isOriginAllowed(origin: string): boolean {
  if (allowedOrigins.includes(origin)) return true;
  // Any localhost port is fine while developing. Production needs an
  // explicit ALLOWED_ORIGINS list.
  if (isProduction) return false;
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

app.use(
  cors({
    credentials: true,
    origin: (origin, cb) => {
      // Same-origin and non-browser requests have no Origin header.
      if (!origin || isOriginAllowed(origin)) return cb(null, true);
      return cb(null, false);
    },
  }),
);
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

// Clerk reads CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY from the environment.
// Without them the app runs in demo mode with one local user.
if (runtimeMode().auth === "clerk") {
  app.use(clerkMiddleware());
}

app.use("/api", router);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// An error no route handled still gets a JSON answer, like every other API
// response, instead of Express's HTML error page.
app.use("/api", (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const status = (err as { status?: unknown }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: err instanceof Error ? err.message : "Bad request" });
    return;
  }
  req.log.error({ err }, "unhandled error");
  if (res.headersSent) return;
  res.status(500).json({ error: "Something went wrong on the server. Please try again." });
});

// `pnpm start` builds the web app first; the API then serves it on the same
// port so there is only one address to open.
const webDist = fromRoot("apps", "web", "dist", "public");
if (existsSync(webDist)) {
  app.use(express.static(webDist, { index: false }));
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(webDist, "index.html"));
  });
}

export default app;
