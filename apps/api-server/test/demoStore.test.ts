import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DemoStore, type StoredDemoResult } from "../src/lib/demoStore";

function fixture(id: string, ts = 0): StoredDemoResult {
  return {
    id,
    filename: `${id}.pdf`,
    documentType: "invoice",
    pages: 1,
    latencyMs: 100,
    data: { value: id },
    schemaName: "invoice",
    schemaValid: true,
    validationErrors: null,
    createdAt: ts,
  };
}

describe("DemoStore", () => {
  it("get() returns null for unknown ids", () => {
    const s = new DemoStore();
    assert.equal(s.get("missing"), null);
  });

  it("set() then get() returns the same payload", () => {
    const s = new DemoStore();
    const v = fixture("a");
    s.set(v, 1000);
    assert.deepEqual(s.get("a", 1000), v);
  });

  it("expires entries after the TTL has passed", () => {
    const s = new DemoStore(10, 5_000); // 5s TTL
    s.set(fixture("a"), 1_000);
    assert.notEqual(s.get("a", 5_999), null);
    assert.equal(s.get("a", 6_001), null); // 5s after insert
    assert.equal(s.size(), 0, "expired entry should be evicted on read miss");
  });

  it("evicts oldest entry when over capacity", () => {
    const s = new DemoStore(2, 60_000);
    s.set(fixture("a"), 1_000);
    s.set(fixture("b"), 2_000);
    s.set(fixture("c"), 3_000);
    assert.equal(s.size(), 2);
    assert.equal(s.get("a", 4_000), null, "oldest (a) should be evicted");
    assert.notEqual(s.get("b", 4_000), null);
    assert.notEqual(s.get("c", 4_000), null);
  });

  it("read promotes entry to most-recently-used (LRU)", () => {
    const s = new DemoStore(2, 60_000);
    s.set(fixture("a"), 1_000);
    s.set(fixture("b"), 2_000);
    // read 'a' so it becomes most-recently-used
    assert.notEqual(s.get("a", 2_500), null);
    s.set(fixture("c"), 3_000); // should evict 'b' now
    assert.equal(s.get("b", 4_000), null);
    assert.notEqual(s.get("a", 4_000), null);
    assert.notEqual(s.get("c", 4_000), null);
  });

  it("setting an existing key promotes it to MRU position", () => {
    const s = new DemoStore(2, 60_000);
    s.set(fixture("a"), 1_000);
    s.set(fixture("b"), 2_000);
    // Re-set 'a' — it should now be the MRU. A subsequent insert of 'c'
    // should evict 'b' (the LRU), not 'a'.
    s.set(fixture("a"), 2_500);
    s.set(fixture("c"), 3_000);
    assert.notEqual(s.get("a", 4_000), null);
    assert.equal(s.get("b", 4_000), null, "LRU 'b' should have been evicted");
    assert.notEqual(s.get("c", 4_000), null);
  });

  it("setting an existing key refreshes TTL without inflating size", () => {
    const s = new DemoStore(3, 5_000);
    s.set(fixture("a"), 1_000);
    s.set(fixture("a"), 4_000); // refresh
    assert.equal(s.size(), 1);
    // would be expired at 6_001 if first insert counted, but refreshed entry survives until 9_000
    assert.notEqual(s.get("a", 8_999), null);
    assert.equal(s.get("a", 9_001), null);
  });

  it("clear() empties the store", () => {
    const s = new DemoStore();
    s.set(fixture("a"));
    s.clear();
    assert.equal(s.size(), 0);
  });
});
