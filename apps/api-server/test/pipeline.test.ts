import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractFromPdf, formatAjvErrors, getValidator, MockModeFileError, validateAgainst } from "../src/lib/extract";
import { changedPaths } from "../src/lib/events";
import { SAMPLES, detectSample, samplePath, type SampleInfo } from "../src/lib/samples";
import { getSchema } from "../src/lib/schemas";
import { fromRoot } from "../src/lib/runtime";
import { TRADE_SETTLEMENT_DATE } from "../src/lib/mockModel";

before(() => {
  delete process.env["OPENAI_API_KEY"];
  process.env["MOCK_LATENCY_MS"] = "0";
});

function sampleInput(sample: SampleInfo) {
  const schema = getSchema(sample.schemaName);
  assert.ok(schema, `missing schema ${sample.schemaName}`);
  return {
    filename: sample.filename,
    fileBase64: readFileSync(samplePath(sample)).toString("base64"),
    schemaJson: schema.schema as Record<string, unknown>,
  };
}

function sample(id: string): SampleInfo {
  const found = SAMPLES.find((s) => s.id === id);
  assert.ok(found);
  return found;
}

describe("sample files", () => {
  it("each sample PDF carries its own marker", () => {
    for (const s of SAMPLES) {
      const b64 = readFileSync(samplePath(s)).toString("base64");
      assert.equal(detectSample(b64)?.id, s.id);
    }
  });

  it("the schema JSON next to each sample matches the schema library", () => {
    for (const s of SAMPLES) {
      const onDisk = JSON.parse(readFileSync(fromRoot("samples", `${s.id}.schema.json`), "utf8"));
      assert.deepEqual(onDisk, getSchema(s.schemaName)?.schema);
    }
  });
});

describe("mock pipeline", () => {
  it("invoice passes the schema check on the first read", async () => {
    const out = await extractFromPdf(sampleInput(sample("invoice")));
    assert.equal(out.schemaValid, true);
    assert.equal(out.retryCount, 0);
    assert.equal(out.attempts.length, 1);
    assert.equal(out.model, "mock");
  });

  it("bank statement fails the first read, then passes after the errors are sent back", async () => {
    const out = await extractFromPdf(sampleInput(sample("bank-statement")));
    assert.equal(out.attempts.length, 2);
    assert.equal(out.attempts[0]?.schemaValid, false);
    assert.deepEqual(out.attempts[0]?.validationErrors, [
      '/statementPeriod/end must match format "date"',
      "/closingBalance must be number",
      '/transactions/2/date must match format "date"',
    ]);
    assert.equal(out.attempts[1]?.schemaValid, true);
    assert.equal(out.schemaValid, true);
    assert.equal(out.validationErrors, null);
  });

  it("trade confirmation fails both reads and keeps the last errors", async () => {
    const out = await extractFromPdf(sampleInput(sample("trade-confirmation")));
    assert.equal(out.attempts.length, 2);
    assert.equal(out.schemaValid, false);
    assert.deepEqual(out.validationErrors, ["/settlementDate must be string"]);
  });

  it("the playground marks every field the first read gets wrong on the sample page", async () => {
    const marks: Record<string, Record<string, unknown>> = JSON.parse(
      readFileSync(fromRoot("apps", "web", "src", "components", "pipeline", "pages", "marks.json"), "utf8"),
    );
    for (const s of SAMPLES) {
      const out = await extractFromPdf(sampleInput(s));
      const wrong = out.attempts[0]?.validationErrors.map((message) => message.split(" ", 1)[0]) ?? [];
      assert.deepEqual(Object.keys(marks[s.id] ?? {}).sort(), wrong.sort(), s.id);
    }
  });

  it("refuses files that are not one of the samples", async () => {
    await assert.rejects(
      extractFromPdf({ filename: "mine.pdf", fileBase64: Buffer.from("%PDF-1.4 hello").toString("base64") }),
      MockModeFileError,
    );
  });
});

describe("validation helpers", () => {
  it("reports a missing required field with its full path", () => {
    const validate = getValidator({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      required: ["a"],
      properties: { a: { type: "object", required: ["b"] } },
    });
    assert.ok(validate);
    validate({ a: {} });
    assert.deepEqual(formatAjvErrors(validate.errors), ["/a/b is required"]);
  });

  it("names each field the schema does not allow", () => {
    const result = validateAgainst(
      {
        type: "object",
        additionalProperties: false,
        properties: { total: { type: "number" }, vendor: { type: "object", additionalProperties: false } },
      },
      { total: 1, tradeId: "T-1", side: "BUY", vendor: { name: "X" } },
    );
    assert.deepEqual(result.errors, [
      "/tradeId is not in the schema",
      "/side is not in the schema",
      "/vendor/name is not in the schema",
    ]);
  });

  it("still compiles draft-07 schemas", () => {
    const result = validateAgainst(
      { $schema: "http://json-schema.org/draft-07/schema#", type: "object", required: ["x"] },
      {},
    );
    assert.deepEqual(result, { checked: true, valid: false, errors: ["/x is required"] });
  });

  it("a reviewer fix with the settlement date makes the trade pass", () => {
    const schema = getSchema("trade-confirmation")?.schema as Record<string, unknown>;
    const out = validateAgainst(schema, {
      tradeId: "TC-2026-000917",
      tradeDate: "2026-04-14",
      settlementDate: TRADE_SETTLEMENT_DATE,
      side: "BUY",
      security: { name: "Example Industries Inc. common stock", isin: "ZZ0000000017" },
      quantity: 1500,
      price: 42.17,
      grossAmount: 63255,
      commission: 12.5,
      netAmount: 63267.5,
      currency: "USD",
      counterparty: "Sample Clearing Desk",
    });
    assert.equal(out.valid, true, out.errors.join("; "));
  });

  it("changedPaths lists only the fields that differ", () => {
    assert.deepEqual(
      changedPaths(
        { a: 1, b: { c: null, d: [1, 2] } },
        { a: 1, b: { c: "x", d: [1, 3] } },
      ),
      ["/b/c", "/b/d/1"],
    );
    assert.deepEqual(changedPaths({ a: 1 }, { a: 1 }), []);
  });
});
