import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { checkRateLimit, _resetBucketsForTests } from "../src/lib/rateLimit";

describe("checkRateLimit", () => {
  beforeEach(() => _resetBucketsForTests());

  it("uses burst as the initial capacity", () => {
    const r1 = checkRateLimit("k1", { perMinute: 60, burst: 3 });
    const r2 = checkRateLimit("k1", { perMinute: 60, burst: 3 });
    const r3 = checkRateLimit("k1", { perMinute: 60, burst: 3 });
    const r4 = checkRateLimit("k1", { perMinute: 60, burst: 3 });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, true);
    assert.equal(r4.ok, false);
    assert.ok(r4.retryAfterSeconds >= 1);
  });

  it("falls back to perMinute as the burst when burst is omitted", () => {
    // perMinute=2 → capacity 2, then 3rd call should fail
    assert.equal(checkRateLimit("k2", { perMinute: 2 }).ok, true);
    assert.equal(checkRateLimit("k2", { perMinute: 2 }).ok, true);
    assert.equal(checkRateLimit("k2", { perMinute: 2 }).ok, false);
  });

  it("reports a retryAfterSeconds floor of 1 second when blocked", () => {
    // perMinute very low → next token in ~minutes
    const r1 = checkRateLimit("k3", { perMinute: 0.05, burst: 1 });
    assert.equal(r1.ok, true);
    const r2 = checkRateLimit("k3", { perMinute: 0.05, burst: 1 });
    assert.equal(r2.ok, false);
    assert.ok(r2.retryAfterSeconds >= 1);
  });

  it("namespaces buckets per key — keys do not interfere", () => {
    assert.equal(checkRateLimit("alpha", { perMinute: 1, burst: 1 }).ok, true);
    assert.equal(checkRateLimit("alpha", { perMinute: 1, burst: 1 }).ok, false);
    // Different key has its own fresh bucket
    assert.equal(checkRateLimit("beta", { perMinute: 1, burst: 1 }).ok, true);
  });

  it("refills tokens over wall-clock time", async () => {
    // 600/min → 10/sec → 1 token / 100ms
    assert.equal(
      checkRateLimit("refill", { perMinute: 600, burst: 1 }).ok,
      true,
    );
    assert.equal(
      checkRateLimit("refill", { perMinute: 600, burst: 1 }).ok,
      false,
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      checkRateLimit("refill", { perMinute: 600, burst: 1 }).ok,
      true,
      "bucket should refill after 200ms",
    );
  });
});
