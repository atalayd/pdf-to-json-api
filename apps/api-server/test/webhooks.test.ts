import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextRetryDelayMs } from "../src/lib/webhooks";

describe("webhook retries", () => {
  it("waits 1m, 5m, 30m, 2h and 12h, then gives up", () => {
    const minutes = [1, 2, 3, 4, 5, 6].map((attempt) => {
      const ms = nextRetryDelayMs(attempt);
      return ms === null ? null : ms / 60_000;
    });
    assert.deepEqual(minutes, [1, 5, 30, 120, 720, null]);
  });
});
