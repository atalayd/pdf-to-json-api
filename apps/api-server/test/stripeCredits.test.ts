import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readCreditCents, creditCentsForPrice } from "../src/lib/stripeCredits";

describe("readCreditCents", () => {
  it("returns null when both metadata bags are missing or empty", () => {
    assert.equal(readCreditCents(null, null), null);
    assert.equal(readCreditCents({}, {}), null);
    assert.equal(readCreditCents(undefined, undefined), null);
  });

  it("prefers price.metadata.credits_cents", () => {
    assert.equal(
      readCreditCents({ credits_cents: 1000 }, { credit_cents: 9999 }),
      1000,
    );
  });

  it("falls back to price.metadata.credit_cents", () => {
    assert.equal(
      readCreditCents({ credit_cents: 500 }, { credit_cents: 9999 }),
      500,
    );
  });

  it("falls back to product metadata when price metadata is empty", () => {
    assert.equal(readCreditCents({}, { credits_cents: 250 }), 250);
    assert.equal(readCreditCents({}, { credit_cents: 125 }), 125);
  });

  it("accepts numeric strings (Stripe metadata is stringly typed)", () => {
    assert.equal(readCreditCents({ credits_cents: "750" }, null), 750);
  });

  it("rejects non-positive or non-numeric values and tries the next source", () => {
    assert.equal(readCreditCents({ credits_cents: 0 }, { credits_cents: 200 }), 200);
    assert.equal(readCreditCents({ credits_cents: -1 }, { credits_cents: 200 }), 200);
    assert.equal(readCreditCents({ credits_cents: "abc" }, { credits_cents: 200 }), 200);
  });
});

describe("creditCentsForPrice", () => {
  it("returns null for null/undefined prices", () => {
    assert.equal(creditCentsForPrice(null), null);
    assert.equal(creditCentsForPrice(undefined), null);
  });

  it("uses metadata when present (even if unit_amount also exists)", () => {
    assert.equal(
      creditCentsForPrice({
        metadata: { credits_cents: 1500 },
        unit_amount: 999,
        product: null,
      } as never),
      1500,
    );
  });

  it("falls back to unit_amount when no metadata is configured", () => {
    assert.equal(
      creditCentsForPrice({
        metadata: null,
        unit_amount: 2999,
        product: null,
      } as never),
      2999,
    );
  });

  it("reads metadata from an expanded product object", () => {
    assert.equal(
      creditCentsForPrice({
        metadata: null,
        unit_amount: 100,
        product: { metadata: { credits_cents: 4000 } },
      } as never),
      4000,
    );
  });

  it("returns null when neither metadata nor unit_amount provide a value", () => {
    assert.equal(
      creditCentsForPrice({
        metadata: null,
        unit_amount: null,
        product: null,
      } as never),
      null,
    );
  });

  it("ignores a product reference that is just a string id", () => {
    assert.equal(
      creditCentsForPrice({
        metadata: null,
        unit_amount: 500,
        product: "prod_123",
      } as never),
      500,
    );
  });
});
