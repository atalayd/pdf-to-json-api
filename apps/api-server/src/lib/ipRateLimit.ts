import type { Request } from "express";
import { checkRateLimit, type RateLimitResult } from "./rateLimit";

/**
 * Per-IP rate limit for the public no-auth demo endpoint.
 *
 * Uses the existing token-bucket implementation but namespaces keys with
 * "ip:" so they cannot collide with per-API-key buckets.
 *
 * Defaults are tuned for the landing-page demo: 3 extractions / hour with
 * burst 1, so a casual visitor gets to try the product but a single IP
 * cannot empty our OpenAI budget. Tweak the args (perHour) for endpoints
 * that need tighter limits.
 */
const DEFAULT_PER_HOUR = 3;

export function clientIpFor(req: Request): string {
  // Express respects `app.set('trust proxy', ...)` when populating req.ip.
  // A reverse proxy adds X-Forwarded-For, so when trust proxy is enabled
  // req.ip is the visitor's address rather than the proxy's.
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

export interface IpRateLimitOptions {
  perHour?: number;
  burst?: number;
  scope?: string;
}

/**
 * Check the demo rate limit for a given request. Caller is responsible for
 * setting Retry-After / 429 headers and writing the response.
 */
export function checkIpRateLimit(
  req: Request,
  opts: IpRateLimitOptions = {},
): RateLimitResult {
  const perHour = opts.perHour ?? DEFAULT_PER_HOUR;
  // Token-bucket math is per-minute; convert hourly rate accordingly.
  const perMinute = perHour / 60;
  const burst = opts.burst ?? 1;
  const key = `ip:${opts.scope ?? "demo"}:${clientIpFor(req)}`;
  return checkRateLimit(key, { perMinute, burst });
}
