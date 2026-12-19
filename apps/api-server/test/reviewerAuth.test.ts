import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseReviewerAllowlist } from "../src/lib/reviewerAuth";

describe("parseReviewerAllowlist", () => {
  it("returns an empty Set when env var is missing", () => {
    assert.equal(parseReviewerAllowlist(undefined).size, 0);
    assert.equal(parseReviewerAllowlist("").size, 0);
  });

  it("splits on commas, trims whitespace, lower-cases", () => {
    const set = parseReviewerAllowlist("  Alice@Example.com , bob@example.net ");
    assert.equal(set.size, 2);
    assert.equal(set.has("alice@example.com"), true);
    assert.equal(set.has("bob@example.net"), true);
    assert.equal(set.has("Alice@Example.com"), false);
  });

  it("ignores empty entries from sloppy commas", () => {
    const set = parseReviewerAllowlist(",,a@example.com,, ,c@example.org,");
    assert.deepEqual(Array.from(set).sort(), ["a@example.com", "c@example.org"]);
  });

  it("dedupes case variants", () => {
    const set = parseReviewerAllowlist("a@example.com,A@EXAMPLE.COM");
    assert.equal(set.size, 1);
  });
});
