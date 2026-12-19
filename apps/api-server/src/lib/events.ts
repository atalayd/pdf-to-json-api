import { asc, eq } from "drizzle-orm";
import { db, extractionEventsTable, type ExtractionEvent } from "@workspace/db";
import { newId } from "./apiKey";
import type { ExtractOutput } from "./extract";

export type EventStep =
  | "received"
  | "attempt"
  | "routed_to_review"
  | "completed"
  | "failed"
  | "review_claimed"
  | "review_released"
  | "review_approved"
  | "review_rejected";

export type NewEvent = {
  step: EventStep;
  actor?: string;
  actorLabel?: string | null;
  detail?: Record<string, unknown> | null;
};

type Executor = Pick<typeof db, "insert">;

// Rows get strictly increasing timestamps within one write, so the timeline
// keeps its order even when several steps land in the same millisecond.
export async function recordEvents(
  extractionId: string,
  events: NewEvent[],
  executor: Executor = db,
): Promise<void> {
  if (events.length === 0) return;
  const base = Date.now();
  await executor.insert(extractionEventsTable).values(
    events.map((e, i) => ({
      id: newId("evt"),
      extractionId,
      step: e.step,
      actor: e.actor ?? "system",
      actorLabel: e.actorLabel ?? (e.actor ? null : "Pipeline"),
      detail: e.detail ?? null,
      createdAt: new Date(base + i),
    })),
  );
}

export async function listEvents(extractionId: string): Promise<ExtractionEvent[]> {
  return db
    .select()
    .from(extractionEventsTable)
    .where(eq(extractionEventsTable.extractionId, extractionId))
    .orderBy(asc(extractionEventsTable.createdAt));
}

// The pipeline part of the trail: what came in, what each model attempt
// returned, what the schema check said, and where the document went next.
export function pipelineEvents(args: {
  filename: string;
  source: "api" | "playground";
  schemaName?: string | null;
  out: ExtractOutput;
  routedToReview: boolean;
  billedCents: number;
}): NewEvent[] {
  const { out } = args;
  const events: NewEvent[] = [
    {
      step: "received",
      detail: {
        filename: args.filename,
        source: args.source,
        model: out.model,
        schemaChecked: out.schemaValid !== null,
        schemaName: args.schemaName ?? null,
      },
    },
  ];
  for (const a of out.attempts) {
    events.push({
      step: "attempt",
      detail: {
        attempt: a.attempt,
        schemaValid: a.schemaValid,
        validationErrors: a.validationErrors,
        latencyMs: a.latencyMs,
        data: a.data,
        sentErrorsBack: a.attempt === 2,
      },
    });
  }
  events.push(
    args.routedToReview
      ? {
          step: "routed_to_review",
          detail: { validationErrors: out.validationErrors ?? [], billedCents: 0 },
        }
      : {
          step: "completed",
          detail: {
            schemaValid: out.schemaValid,
            retryCount: out.retryCount,
            billedCents: args.billedCents,
          },
        },
  );
  return events;
}

// Field-level difference between what the model returned and what the
// reviewer approved. Paths are JSON pointers, matching validation errors.
export function changedPaths(before: unknown, after: unknown, base = ""): string[] {
  if (Object.is(before, after)) return [];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === "object";
  if (!isObj(before) || !isObj(after) || Array.isArray(before) !== Array.isArray(after)) {
    return [base || "(root)"];
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].flatMap((k) => changedPaths(before[k], after[k], `${base}/${k}`));
}

export function serializeEvent(e: ExtractionEvent) {
  return {
    id: e.id,
    extractionId: e.extractionId,
    step: e.step,
    actor: e.actor,
    actorLabel: e.actorLabel ?? null,
    detail: (e.detail as Record<string, unknown> | null) ?? null,
    createdAt: e.createdAt.toISOString(),
  };
}
