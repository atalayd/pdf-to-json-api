import { createHash, randomBytes } from "node:crypto";
import { runtimeMode } from "./runtime";

// Keys made in demo mode say so in their prefix, so one can never be mistaken
// for a key from a real deployment.
function keyPrefix(): string {
  return runtimeMode().auth === "demo" ? "sk_test_" : "sk_live_";
}

export function generateApiKeySecret(): {
  secret: string;
  prefix: string;
  lastFour: string;
  hash: string;
} {
  const random = randomBytes(24).toString("base64url");
  const prefixText = keyPrefix();
  const secret = `${prefixText}${random}`;
  const lastFour = secret.slice(-4);
  const prefix = secret.slice(0, prefixText.length + 6);
  const hash = hashApiKey(secret);
  return { secret, prefix, lastFour, hash };
}

export function hashApiKey(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("base64url")}`;
}
