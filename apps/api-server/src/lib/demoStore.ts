/**
 * In-process LRU + TTL store for public demo extractions.
 *
 * Why not the database: demo runs are anonymous, throwaway, and viral by
 * design. Persisting them would let strangers fill the extractions table
 * for authenticated users and complicate the data model. A 24h in-memory
 * cache is enough to power the "Share this result" deep-link without
 * leaking demo data into accounts.
 *
 * Serverless / multi-instance caveat: each replica has its own cache, so a
 * shared link is best-effort across reboots and scale events. Acceptable
 * trade-off for a marketing demo. If we ever scale beyond a single server,
 * back this with Redis or move demo records into a dedicated table.
 *
 * The `now` parameter on the public methods exists purely for tests; runtime
 * callers should omit it and let the implementation use Date.now().
 */

export interface StoredDemoResult {
  id: string;
  filename: string;
  documentType: string | null;
  pages: number;
  latencyMs: number;
  data: Record<string, unknown> | null;
  schemaName: string;
  schemaValid: boolean | null;
  validationErrors: string[] | null;
  createdAt: number;
}

interface Entry {
  value: StoredDemoResult;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const DEFAULT_MAX_ENTRIES = 200;

export class DemoStore {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES,
    private readonly ttlMs: number = DEFAULT_TTL_MS,
  ) {}

  set(value: StoredDemoResult, now: number = Date.now()): void {
    // Evict expired entries before insert so size accounting is honest.
    this.purgeExpired(now);
    if (this.entries.has(value.id)) this.entries.delete(value.id);
    this.entries.set(value.id, { value, expiresAt: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get(id: string, now: number = Date.now()): StoredDemoResult | null {
    const hit = this.entries.get(id);
    if (!hit) return null;
    if (hit.expiresAt <= now) {
      this.entries.delete(id);
      return null;
    }
    // refresh LRU position on read so popular shared links survive longer
    this.entries.delete(id);
    this.entries.set(id, hit);
    return hit.value;
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }

  private purgeExpired(now: number): void {
    // Entries are inserted with a constant `ttlMs`, so iteration order
    // (insertion-order under Map) is monotonically non-decreasing in
    // `expiresAt`. We can stop at the first non-expired entry.
    for (const [k, v] of this.entries) {
      if (v.expiresAt > now) return;
      this.entries.delete(k);
    }
  }
}

// Process-wide singleton used by the route layer.
export const demoStore = new DemoStore();
