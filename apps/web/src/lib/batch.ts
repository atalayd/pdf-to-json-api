export type RowStatus = "pending" | "running" | "success" | "error";

export type ExtractReply = {
  id: string;
  status: "success" | "error";
  latencyMs?: number | null;
  costCents?: number | null;
  schemaValid?: boolean | null;
  reviewStatus?: string | null;
  errorMessage?: string | null;
  result?: unknown;
};

export type RowOutcome = {
  status: "success" | "error";
  extractionId?: string;
  latencyMs?: number;
  costCents?: number;
  schemaValid?: boolean | null;
  // Still broke the schema after the retry, so it waits for a reviewer.
  sentToReview?: boolean;
  errorMessage?: string;
  result?: Record<string, unknown> | null;
};

// Rows that a new run picks up: anything not started yet, plus failures so a
// second click retries them.
export function isRunnable(row: { status: RowStatus }): boolean {
  return row.status === "pending" || row.status === "error";
}

export function outcomeFromReply(reply: ExtractReply): RowOutcome {
  if (reply.status === "error") {
    return {
      status: "error",
      extractionId: reply.id,
      latencyMs: reply.latencyMs ?? 0,
      errorMessage: reply.errorMessage ?? "Extraction failed",
      schemaValid: reply.schemaValid ?? null,
    };
  }
  return {
    status: "success",
    extractionId: reply.id,
    latencyMs: reply.latencyMs ?? 0,
    costCents: reply.costCents ?? 0,
    schemaValid: reply.schemaValid ?? null,
    sentToReview: reply.reviewStatus === "pending",
    result: (reply.result as Record<string, unknown> | null | undefined) ?? null,
  };
}

export type BatchCounts = { done: number; sentToReview: number; failed: number };

export function summarize(rows: readonly { status: RowStatus; sentToReview?: boolean }[]): BatchCounts {
  const finished = rows.filter((r) => r.status === "success");
  return {
    done: finished.filter((r) => !r.sentToReview).length,
    sentToReview: finished.filter((r) => r.sentToReview).length,
    failed: rows.filter((r) => r.status === "error").length,
  };
}

// Runs `extract` over the rows with at most `concurrency` calls in flight and
// reports each finished row as soon as it lands. The rows are a snapshot taken
// by the caller, so nothing here depends on when React applies state updates.
export async function runBatch<Row extends { id: string }>(
  rows: readonly Row[],
  extract: (row: Row) => Promise<ExtractReply>,
  onDone: (id: string, outcome: RowOutcome) => void,
  concurrency: number,
): Promise<RowOutcome[]> {
  const queue = [...rows];
  const outcomes: RowOutcome[] = [];
  const worker = async (): Promise<void> => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      let outcome: RowOutcome;
      try {
        outcome = outcomeFromReply(await extract(row));
      } catch (err) {
        outcome = { status: "error", errorMessage: err instanceof Error ? err.message : "Network error" };
      }
      outcomes.push(outcome);
      onDone(row.id, outcome);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return outcomes;
}
