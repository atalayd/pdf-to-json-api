type Bucket = { tokens: number; updatedAt: number };

const buckets = new Map<string, Bucket>();

export interface RateLimitConfig {
  perMinute: number;
  burst?: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export function checkRateLimit(
  key: string,
  cfg: RateLimitConfig,
): RateLimitResult {
  const now = Date.now();
  const capacity = cfg.burst ?? cfg.perMinute;
  const refillPerMs = cfg.perMinute / 60_000;

  let b = buckets.get(key);
  if (!b) {
    b = { tokens: capacity, updatedAt: now };
    buckets.set(key, b);
  } else {
    const elapsed = now - b.updatedAt;
    b.tokens = Math.min(capacity, b.tokens + elapsed * refillPerMs);
    b.updatedAt = now;
  }

  if (b.tokens >= 1) {
    b.tokens -= 1;
    return {
      ok: true,
      remaining: Math.floor(b.tokens),
      retryAfterSeconds: 0,
      resetAt: now + (capacity - b.tokens) / refillPerMs,
    };
  }
  const needed = 1 - b.tokens;
  const retryMs = Math.ceil(needed / refillPerMs);
  return {
    ok: false,
    remaining: 0,
    retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
    resetAt: now + retryMs,
  };
}

export function _resetBucketsForTests(): void {
  buckets.clear();
}
