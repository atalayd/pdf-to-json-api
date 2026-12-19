import "./loadEnv";
import { initDb } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { fromRoot, runtimeMode } from "./lib/runtime";
import { startWebhookWorker } from "./lib/webhooks";

const port = Number(process.env["PORT"] ?? "3400");
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${process.env["PORT"]}"`);
}
// Only this machine can reach the API unless HOST says otherwise, for
// example HOST=0.0.0.0 inside a container.
const host = process.env["HOST"] || "127.0.0.1";

const database = await initDb({
  migrationsFolder: fromRoot("lib", "db", "migrations"),
  embeddedDir: process.env["EMBEDDED_DB_DIR"] || fromRoot(".data", "db"),
});

startWebhookWorker();

app.listen(port, host, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  const mode = runtimeMode();
  logger.info(
    {
      host,
      port,
      database,
      auth: mode.auth,
      model: mode.model,
      billing: mode.billing ? "on" : "off",
    },
    `Ready on http://localhost:${port}`,
  );
});
