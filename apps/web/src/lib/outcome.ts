// What happened to one extraction, worked out from what the API stored. Kept
// apart from the components so the rules can be tested without a browser.

export type PipelineAttempt = {
  attempt: number;
  schemaValid: boolean | null;
  validationErrors: string[];
  latencyMs: number;
};

export type PipelineOutcome = "valid" | "retried" | "returned" | "review" | "approved" | "rejected" | "unchecked";

export function outcomeOf(attempts: PipelineAttempt[], reviewStatus: string | null | undefined): PipelineOutcome {
  const last = attempts.at(-1);
  if (!last || last.schemaValid === null) return "unchecked";
  if (reviewStatus === "approved") return "approved";
  if (reviewStatus === "rejected") return "rejected";
  if (reviewStatus) return "review";
  // Still failing with no review status: the key does not route failures to
  // review, so the caller got the data back with the errors.
  if (last.schemaValid === false) return "returned";
  return attempts.length > 1 ? "retried" : "valid";
}

export type Result = { label: string; tone: "ok" | "review" | "bad" };

// The short status shown in lists. Only data that passed (or had no schema to
// pass) and reviewer-approved corrections count as ok, the same rule the
// success rate uses. Review labels match the Review column on Extractions.
export function resultOf(ext: {
  status: string;
  schemaValid?: boolean | null;
  reviewStatus?: string | null;
}): Result {
  if (ext.reviewStatus === "pending") return { label: "queued", tone: "review" };
  if (ext.reviewStatus === "in_progress") return { label: "in review", tone: "review" };
  if (ext.reviewStatus === "approved") return { label: "corrected", tone: "ok" };
  if (ext.reviewStatus === "rejected") return { label: "rejected", tone: "bad" };
  if (ext.status !== "success") return { label: ext.status, tone: "bad" };
  if (ext.schemaValid === false) return { label: "schema failed", tone: "bad" };
  return { label: "success", tone: "ok" };
}
