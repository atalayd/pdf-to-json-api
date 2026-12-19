import { existsSync } from "node:fs";
import { fromRoot } from "./lib/runtime";

// Imported first by index.ts so the values are in place before any module
// reads process.env. Node's --env-file-if-exists flag prints a notice when the
// file is missing, which reads like an error on a fresh clone with no .env.
const envFile = fromRoot(".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
