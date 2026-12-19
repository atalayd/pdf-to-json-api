import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { ExtractionEvent } from "@workspace/api-client-react";
import type { PipelineAttempt } from "@/lib/outcome";

type Detail = Record<string, unknown>;

function asDetail(value: unknown): Detail {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Detail) : {};
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

// Rebuilds the model attempts from the stored audit events, so a past
// extraction can replay the same pipeline view as a live one.
export function attemptsFromEvents(events: ExtractionEvent[] | undefined): PipelineAttempt[] {
  return (events ?? [])
    .filter((e) => e.step === "attempt")
    .map((e) => {
      const d = asDetail(e.detail);
      return {
        attempt: typeof d["attempt"] === "number" ? d["attempt"] : 1,
        schemaValid: typeof d["schemaValid"] === "boolean" ? d["schemaValid"] : null,
        validationErrors: asStrings(d["validationErrors"]),
        latencyMs: typeof d["latencyMs"] === "number" ? d["latencyMs"] : 0,
      };
    });
}

function describe(event: ExtractionEvent): { title: string; text: string | null; tone: string } {
  const d = asDetail(event.detail);
  switch (event.step) {
    case "received":
      return {
        title: "Received",
        text: `${String(d["filename"] ?? "PDF")} from the ${d["source"] === "api" ? "API" : "playground"}, model ${String(d["model"] ?? "unknown")}`,
        tone: "bg-sky-400",
      };
    case "attempt": {
      const errors = asStrings(d["validationErrors"]);
      const valid = d["schemaValid"];
      return {
        title: `Read ${String(d["attempt"] ?? 1)}${d["sentErrorsBack"] ? " (errors sent back)" : ""}`,
        text:
          valid === true
            ? "Passed the schema check"
            : valid === false
              ? `Failed: ${errors.join("; ")}`
              : "No schema to check",
        tone: valid === false ? "bg-rose-400" : "bg-emerald-400",
      };
    }
    case "routed_to_review":
      return { title: "Sent to review", text: "Failed twice, waiting for a person. Not billed.", tone: "bg-amber-400" };
    case "completed":
      return { title: "Returned", text: `Billed ${String(d["billedCents"] ?? 0)}¢`, tone: d["schemaValid"] === false ? "bg-rose-400" : "bg-emerald-400" };
    case "failed":
      return { title: "Failed", text: String(d["error"] ?? ""), tone: "bg-rose-400" };
    case "review_claimed":
      return { title: "Claimed", text: null, tone: "bg-violet-400" };
    case "review_released":
      return { title: "Released", text: null, tone: "bg-violet-400" };
    case "review_approved": {
      const changed = asStrings(d["changedFields"]);
      const note = typeof d["note"] === "string" && d["note"] ? ` Note: ${d["note"]}` : "";
      return {
        title: "Approved",
        text: `${changed.length ? `Changed ${changed.join(", ")}.` : "Approved as returned."}${note}`,
        tone: "bg-emerald-400",
      };
    }
    case "review_rejected": {
      const note = typeof d["note"] === "string" && d["note"] ? d["note"] : null;
      return { title: "Rejected", text: note, tone: "bg-rose-400" };
    }
    default:
      return { title: event.step, text: null, tone: "bg-muted-foreground" };
  }
}

export function AuditTrail({ events }: { events: ExtractionEvent[] | undefined }): React.JSX.Element {
  const reduce = useReducedMotion() ?? false;
  if (!events || events.length === 0) {
    return <p className="text-sm text-muted-foreground">No audit events recorded.</p>;
  }
  return (
    <ol className="relative flex flex-col gap-3 border-l border-border pl-4">
      {events.map((event, i) => {
        const { title, text, tone } = describe(event);
        return (
          <motion.li
            key={event.id}
            initial={reduce ? false : { opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: reduce ? 0 : i * 0.05, duration: 0.25 }}
            className="relative text-sm"
          >
            <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-background ${tone}`} />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium text-foreground">{title}</span>
              <time className="font-mono text-[11px] text-muted-foreground" dateTime={event.createdAt}>
                {new Date(event.createdAt).toLocaleTimeString()}
              </time>
            </div>
            <p className="text-xs text-muted-foreground">
              {event.actorLabel ?? event.actor}
              {text ? ` · ${text}` : ""}
            </p>
          </motion.li>
        );
      })}
    </ol>
  );
}
