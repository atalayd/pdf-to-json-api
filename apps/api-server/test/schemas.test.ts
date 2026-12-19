import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { SCHEMA_LIBRARY, getSchema, listSchemas } from "../src/lib/schemas";

function makeAjv() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats.default(ajv);
  return ajv;
}

describe("schema library", () => {
  it("exposes the canonical pre-built schemas", () => {
    const names = Object.keys(SCHEMA_LIBRARY).sort();
    assert.deepEqual(names, ["bank-statement", "invoice", "lease", "receipt", "trade-confirmation"]);
  });

  it("listSchemas() omits the schema body to keep payloads small", () => {
    for (const entry of listSchemas()) {
      assert.equal("schema" in entry, false);
      assert.equal(typeof entry.name, "string");
      assert.equal(typeof entry.title, "string");
      assert.equal(typeof entry.description, "string");
    }
  });

  it("getSchema returns null for unknown names without throwing", () => {
    assert.equal(getSchema("does-not-exist"), null);
    assert.equal(getSchema("__proto__"), null); // prototype-pollution defense
  });

  it("every shipped schema compiles under draft 2020-12", () => {
    const ajv = makeAjv();
    for (const entry of Object.values(SCHEMA_LIBRARY)) {
      // throws on bad keywords / invalid JSON Schema
      const compiled = ajv.compile(entry.schema);
      assert.equal(typeof compiled, "function", `${entry.name} did not compile`);
    }
  });

  it("invoice schema accepts a realistic invoice and rejects garbage", () => {
    const ajv = makeAjv();
    const validate = ajv.compile(SCHEMA_LIBRARY.invoice.schema);
    assert.equal(
      validate({
        invoiceNumber: "INV-001",
        currency: "USD",
        totalAmount: 149.99,
        invoiceDate: "2024-01-15",
        vendor: { name: "Lumen & Ledger Paper Co." },
        lineItems: [{ description: "A4 copy paper", amount: 149.99 }],
      }),
      true,
      validate.errors ? JSON.stringify(validate.errors) : undefined,
    );
    assert.equal(validate({ totally: "wrong" }), false);
    // Missing required currency
    assert.equal(validate({ invoiceNumber: "X", totalAmount: 1 }), false);
    // Bad currency code
    assert.equal(
      validate({ invoiceNumber: "X", currency: "usd", totalAmount: 1 }),
      false,
    );
    // Extra prop blocked
    assert.equal(
      validate({
        invoiceNumber: "X",
        currency: "USD",
        totalAmount: 1,
        bogus: 1,
      }),
      false,
    );
  });

  it("lease schema accepts a realistic lease and rejects missing fields", () => {
    const ajv = makeAjv();
    const validate = ajv.compile(SCHEMA_LIBRARY.lease.schema);
    assert.equal(
      validate({
        propertyAddress: "100 Main St",
        monthlyRentAmount: 2500,
        currency: "USD",
        startDate: "2024-06-01",
        landlord: { name: "Sample Property Group" },
        utilitiesIncluded: ["water", "trash"],
      }),
      true,
      validate.errors ? JSON.stringify(validate.errors) : undefined,
    );
    // termMonths must be >= 1
    assert.equal(
      validate({
        monthlyRentAmount: 1,
        currency: "USD",
        startDate: "2024-06-01",
        termMonths: 0,
      }),
      false,
    );
    // Bad utility enum value
    assert.equal(
      validate({
        monthlyRentAmount: 1,
        currency: "USD",
        startDate: "2024-06-01",
        utilitiesIncluded: ["bandwidth"],
      }),
      false,
    );
  });

  it("receipt schema accepts a realistic receipt and enforces card pattern", () => {
    const ajv = makeAjv();
    const validate = ajv.compile(SCHEMA_LIBRARY.receipt.schema);
    assert.equal(
      validate({
        merchantName: "Corner Cafe Example",
        transactionDate: "2024-08-12T09:30:00Z",
        currency: "USD",
        totalAmount: 6.5,
        paymentMethod: "credit_card",
        cardLastFour: "4242",
      }),
      true,
      validate.errors ? JSON.stringify(validate.errors) : undefined,
    );
    // cardLastFour must be exactly four digits
    assert.equal(
      validate({ currency: "USD", totalAmount: 1, cardLastFour: "12" }),
      false,
    );
  });
});
