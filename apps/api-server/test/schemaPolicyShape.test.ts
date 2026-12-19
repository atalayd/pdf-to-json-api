import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_FREE_VALIDATION_FAILS,
  startOfUtcDay,
} from "../src/lib/schemaPolicy";

describe("schemaPolicy constants", () => {
  it("exposes a generous-but-finite daily quota", () => {
    assert.ok(Number.isInteger(DAILY_FREE_VALIDATION_FAILS));
    // honest customers shouldn't hit this; abusers will. Sanity-check the band.
    assert.ok(
      DAILY_FREE_VALIDATION_FAILS >= 5 && DAILY_FREE_VALIDATION_FAILS <= 1000,
      `Quota out of expected band: ${DAILY_FREE_VALIDATION_FAILS}`,
    );
  });
});

describe("startOfUtcDay", () => {
  it("returns midnight UTC for any wall time within the same UTC day", () => {
    const noonUtc = new Date("2024-06-15T12:34:56.789Z");
    const start = startOfUtcDay(noonUtc);
    assert.equal(start.toISOString(), "2024-06-15T00:00:00.000Z");
  });

  it("does not mutate the input Date", () => {
    const t = new Date("2024-06-15T12:34:56.789Z");
    startOfUtcDay(t);
    assert.equal(t.toISOString(), "2024-06-15T12:34:56.789Z");
  });

  it("returns a stable midnight when called twice within the same day", () => {
    const a = startOfUtcDay(new Date("2024-06-15T01:00:00Z"));
    const b = startOfUtcDay(new Date("2024-06-15T23:59:59Z"));
    assert.equal(a.getTime(), b.getTime());
  });

  it("rolls over at the UTC boundary, not the local one", () => {
    const lateUtc = new Date("2024-06-15T23:59:59Z");
    const earlyNextDay = new Date("2024-06-16T00:00:01Z");
    assert.notEqual(
      startOfUtcDay(lateUtc).getTime(),
      startOfUtcDay(earlyNextDay).getTime(),
    );
  });
});
