import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbKind = "postgres" | "embedded";

type InitOptions = {
  migrationsFolder: string;
  // Folder for the embedded database. "memory://" keeps it in memory.
  embeddedDir: string;
};

// Assigned once by initDb() at startup. Every caller reads it inside a
// request or job, after startup has finished.
export let db: Db;
export let dbKind: DbKind;

let closeDb: () => Promise<void> = async () => {};

export async function initDb(options: InitOptions): Promise<DbKind> {
  const url = process.env["DATABASE_URL"];
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    const pgDb = drizzlePg(pool, { schema });
    await migratePg(pgDb, { migrationsFolder: options.migrationsFolder });
    db = pgDb;
    dbKind = "postgres";
    closeDb = () => pool.end();
    return dbKind;
  }

  if (!options.embeddedDir.startsWith("memory://")) {
    mkdirSync(options.embeddedDir, { recursive: true });
  }
  const client = new PGlite(options.embeddedDir);
  const liteDb = drizzlePglite({ client, schema });
  await migratePglite(liteDb, { migrationsFolder: options.migrationsFolder });
  db = liteDb;
  dbKind = "embedded";
  closeDb = () => client.close();
  return dbKind;
}

export function shutdownDb(): Promise<void> {
  return closeDb();
}

export * from "./schema";
