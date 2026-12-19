import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type RuntimeMode = {
  auth: "demo" | "clerk";
  model: "mock" | "openai";
  billing: boolean;
};

// Every optional service switches on when its key is present and stays off
// otherwise, so a fresh clone runs with no accounts at all.
export function runtimeMode(): RuntimeMode {
  return {
    auth: process.env["CLERK_SECRET_KEY"] ? "clerk" : "demo",
    model: process.env["OPENAI_API_KEY"] ? "openai" : "mock",
    billing: Boolean(process.env["STRIPE_SECRET_KEY"]),
  };
}

let cachedRoot: string | null = null;

// The server runs both from source (tests) and from the esbuild bundle in
// dist/, so paths are resolved from the workspace root instead of from the
// current file.
export function repoRoot(): string {
  if (cachedRoot) return cachedRoot;
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      cachedRoot = dir;
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error("Could not find the workspace root (pnpm-workspace.yaml)");
    }
    dir = parent;
  }
}

export function fromRoot(...parts: string[]): string {
  return path.join(repoRoot(), ...parts);
}
