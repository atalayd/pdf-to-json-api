import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { outcomeOf, resultOf, type PipelineAttempt } from "./outcome";

const pass: PipelineAttempt = { attempt: 1, schemaValid: true, validationErrors: [], latencyMs: 10 };
const fail: PipelineAttempt = { attempt: 1, schemaValid: false, validationErrors: ["/total must be number"], latencyMs: 10 };
const failAgain: PipelineAttempt = { ...fail, attempt: 2 };
const passOnRetry: PipelineAttempt = { ...pass, attempt: 2 };

describe("outcomeOf", () => {
  it("tells a first-read pass from a pass on the retry", () => {
    assert.equal(outcomeOf([pass], null), "valid");
    assert.equal(outcomeOf([fail, passOnRetry], null), "retried");
  });

  it("follows the review status of a document that failed twice", () => {
    assert.equal(outcomeOf([fail, failAgain], "pending"), "review");
    assert.equal(outcomeOf([fail, failAgain], "in_progress"), "review");
    assert.equal(outcomeOf([fail, failAgain], "approved"), "approved");
    assert.equal(outcomeOf([fail, failAgain], "rejected"), "rejected");
  });

  it("says returned, not review, when nothing put the document in the queue", () => {
    assert.equal(outcomeOf([fail, failAgain], null), "returned");
    assert.equal(outcomeOf([fail, failAgain], undefined), "returned");
  });

  it("is unchecked without a schema or without attempts", () => {
    assert.equal(outcomeOf([], null), "unchecked");
    assert.equal(outcomeOf([{ ...pass, schemaValid: null }], null), "unchecked");
  });
});

describe("resultOf", () => {
  it("does not mark a schema failure returned to the caller as a success", () => {
    assert.deepEqual(resultOf({ status: "success", schemaValid: false, reviewStatus: null }), {
      label: "schema failed",
      tone: "bad",
    });
  });

  it("counts passes, unchecked calls and approved corrections as ok", () => {
    assert.equal(resultOf({ status: "success", schemaValid: true }).tone, "ok");
    assert.equal(resultOf({ status: "success", schemaValid: null }).tone, "ok");
    assert.deepEqual(resultOf({ status: "success", schemaValid: false, reviewStatus: "approved" }), {
      label: "corrected",
      tone: "ok",
    });
  });

  it("uses the Extractions review labels", () => {
    assert.equal(resultOf({ status: "success", schemaValid: false, reviewStatus: "pending" }).label, "queued");
    assert.equal(resultOf({ status: "success", schemaValid: false, reviewStatus: "in_progress" }).label, "in review");
    assert.equal(resultOf({ status: "success", schemaValid: false, reviewStatus: "rejected" }).tone, "bad");
    assert.equal(resultOf({ status: "error" }).tone, "bad");
  });
});
