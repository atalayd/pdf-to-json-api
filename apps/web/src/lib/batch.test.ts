import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRunnable, runBatch, summarize, type ExtractReply, type RowStatus } from "./batch";

const samplesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../samples");
const SAMPLE_FILES = ["invoice.pdf", "bank-statement.pdf", "trade-confirmation.pdf"];

type Row = { id: string; filename: string; base64: string; status: RowStatus };

function sampleRows(): Row[] {
  return SAMPLE_FILES.map((filename, i) => ({
    id: `row-${i}`,
    filename,
    base64: readFileSync(path.join(samplesDir, filename)).toString("base64"),
    status: "pending",
  }));
}

// Mirrors what the demo server answers for the three samples: the trade
// confirmation still breaks its schema after the retry.
function fakeExtract(row: Row): Promise<ExtractReply> {
  assert.ok(row.base64.startsWith("JVBER"), `${row.filename} should be sent as a base64 PDF`);
  return Promise.resolve({
    id: `ext_${row.id}`,
    status: "success",
    latencyMs: 5,
    costCents: 1,
    schemaValid: row.filename !== "trade-confirmation.pdf",
    reviewStatus: row.filename === "trade-confirmation.pdf" ? "pending" : null,
    result: { file: row.filename },
  });
}

describe("bulk batch runner", () => {
  it("runs all three samples and ends with one finished row each", async () => {
    const rows = sampleRows();
    const targets = rows.filter(isRunnable);
    const finished = new Map<string, string>();

    const outcomes = await runBatch(targets, fakeExtract, (id, o) => finished.set(id, o.status), 3);

    assert.equal(outcomes.length, 3);
    assert.deepEqual([...finished.keys()].sort(), ["row-0", "row-1", "row-2"]);
    for (const status of finished.values()) assert.ok(status === "success" || status === "error");
    assert.deepEqual(
      outcomes.map((o) => o.schemaValid).sort(),
      [false, true, true],
    );
  });

  it("never has more calls in flight than the concurrency limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const rows = [...sampleRows(), ...sampleRows()].map((r, i) => ({ ...r, id: `r${i}` }));
    await runBatch(
      rows,
      async (row) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return fakeExtract(row);
      },
      () => {},
      2,
    );
    assert.equal(peak, 2);
  });

  it("turns a thrown request into an error row and keeps going", async () => {
    const rows = sampleRows();
    const outcomes = new Map<string, { status: string; errorMessage?: string }>();
    await runBatch(
      rows,
      (row) => (row.id === "row-1" ? Promise.reject(new Error("Network down")) : fakeExtract(row)),
      (id, o) => outcomes.set(id, o),
      3,
    );
    assert.equal(outcomes.get("row-1")?.status, "error");
    assert.equal(outcomes.get("row-1")?.errorMessage, "Network down");
    assert.equal(outcomes.get("row-0")?.status, "success");
    assert.equal(outcomes.get("row-2")?.status, "success");
  });

  it("marks a result that went to the review queue", async () => {
    const outcomes = await runBatch(sampleRows(), fakeExtract, () => {}, 3);
    const counts = summarize(outcomes);
    assert.deepEqual(counts, { done: 2, sentToReview: 1, failed: 0 });
  });

  it("picks up pending and failed rows only", () => {
    const statuses: RowStatus[] = ["pending", "running", "success", "error"];
    assert.deepEqual(
      statuses.filter((status) => isRunnable({ status })),
      ["pending", "error"],
    );
  });
});
