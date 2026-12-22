import React, { useEffect, useState } from "react";
import { Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { Check, FileText, Inbox, Reply, RotateCcw, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import type { PipelineAttempt, PipelineOutcome } from "@/lib/outcome";

type NodeState = "waiting" | "active" | "pass" | "fail" | "review" | "skipped";

type Step = {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  state: NodeState;
  body: React.ReactNode;
};

// Long enough to find the marked fields on a sample page.
const STEP_MS = 1000;

// Validation messages look like "/closingBalance must be number"; the path is
// the first token. Splitting them lets the UI mark the field itself.
function splitError(message: string): { path: string; text: string } {
  const space = message.indexOf(" ");
  if (!message.startsWith("/") || space === -1) return { path: "(root)", text: message };
  return { path: message.slice(0, space), text: message.slice(space + 1) };
}

function FieldChip({
  message,
  fixed,
  delay,
  reduce,
  fixedLabel = "fixed on retry",
}: {
  message: string;
  fixed: boolean | null;
  delay: number;
  reduce: boolean;
  fixedLabel?: string;
}) {
  const { path, text } = splitError(message);
  const [showFixed, setShowFixed] = useState(reduce && fixed === true);
  useEffect(() => {
    if (fixed !== true || reduce) return;
    const t = setTimeout(() => setShowFixed(true), delay * 1000 + 350);
    return () => clearTimeout(t);
  }, [fixed, delay, reduce]);
  const ok = showFixed;
  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: reduce ? 0 : delay, duration: 0.25 }}
      className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors duration-300 ${
        ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
          : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
      }`}
    >
      <span className="inline-flex items-center gap-1 font-mono font-medium break-all">
        {ok ? <Check className="h-3 w-3 shrink-0" /> : <X className="h-3 w-3 shrink-0" />}
        {path}
      </span>
      <span className={`break-words ${ok ? "line-through decoration-emerald-600/50 opacity-70" : "opacity-90"}`}>
        {text}
      </span>
      {ok && <span className="font-medium text-emerald-700 dark:text-emerald-300">{fixedLabel}</span>}
      {fixed === false && <span className="font-medium text-rose-700 dark:text-rose-300">still wrong</span>}
    </motion.li>
  );
}

function buildSteps(
  attempts: PipelineAttempt[],
  outcome: PipelineOutcome,
  filename: string,
  reduce: boolean,
  reviewMessage: React.ReactNode | undefined,
): Step[] {
  const first = attempts[0];
  const second = attempts[1];
  if (!first) return [];
  const steps: Step[] = [
    {
      key: "read",
      icon: FileText,
      title: "Read",
      state: "pass",
      body: (
        <>
          The model read <span className="font-mono text-foreground">{filename}</span> and returned JSON in{" "}
          {first.latencyMs} ms.
        </>
      ),
    },
  ];

  if (first.schemaValid === null) {
    steps.push({
      key: "check",
      icon: ShieldCheck,
      title: "Check",
      state: "skipped",
      body: "No JSON Schema was sent, so there was nothing to check against.",
    });
    return steps;
  }

  steps.push({
    key: "check",
    icon: ShieldCheck,
    title: "Check",
    state: first.schemaValid ? "pass" : "fail",
    body: first.schemaValid ? (
      "Every field matches the schema."
    ) : (
      <>
        <p>
          {first.validationErrors.length} {first.validationErrors.length === 1 ? "field breaks" : "fields break"} the
          schema.
        </p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {first.validationErrors.map((e, i) => (
            <FieldChip key={e} message={e} fixed={null} delay={0.1 + i * 0.08} reduce={reduce} />
          ))}
        </ul>
      </>
    ),
  });

  if (second) {
    const stillWrong = new Set(second.validationErrors.map((e) => splitError(e).path));
    steps.push({
      key: "retry",
      icon: RotateCcw,
      title: "Retry",
      state: second.schemaValid ? "pass" : "fail",
      body: (
        <>
          <p>
            Sent those errors back and asked again. The second read took {second.latencyMs} ms.
          </p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {first.validationErrors.map((e, i) => (
              <FieldChip
                key={e}
                message={e}
                fixed={!stillWrong.has(splitError(e).path)}
                delay={0.1 + i * 0.12}
                reduce={reduce}
              />
            ))}
          </ul>
        </>
      ),
    });
  }

  const stillWrong = (second ?? first).validationErrors;
  if (outcome === "approved" || outcome === "rejected") {
    steps.push({
      key: "review",
      icon: Inbox,
      title: "Review",
      state: "review",
      body: "Still wrong after the retry, so it waited in the review queue for a person.",
    });
    steps.push(
      outcome === "approved"
        ? {
            key: "result",
            icon: UserCheck,
            title: "Approved",
            state: "pass",
            body: (
              <>
                <p>A reviewer corrected the JSON and approved it. The correction passed the same schema check.</p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {stillWrong.map((e, i) => (
                    <FieldChip
                      key={e}
                      message={e}
                      fixed
                      delay={0.1 + i * 0.12}
                      reduce={reduce}
                      fixedLabel="fixed by the reviewer"
                    />
                  ))}
                </ul>
              </>
            ),
          }
        : {
            key: "result",
            icon: UserX,
            title: "Rejected",
            state: "fail",
            body: "A reviewer rejected it, so no data was returned and nothing was billed.",
          },
    );
  } else if (outcome === "review") {
    steps.push({
      key: "result",
      icon: Inbox,
      title: "Review",
      state: "review",
      body: reviewMessage ?? (
        <>
          Still wrong after the retry, so it went to the{" "}
          <Link href="/reviewer" className="font-medium text-amber-700 underline underline-offset-4 dark:text-amber-300">
            review queue
          </Link>
          . Nothing is billed while it waits.
        </>
      ),
    });
  } else if (outcome === "returned") {
    steps.push({
      key: "result",
      icon: Reply,
      title: "Returned",
      state: "fail",
      body: (
        <>
          Still wrong after the retry. This key does not send failures to the review queue, so the data went back
          to the caller with <span className="font-mono text-foreground">schemaValid: false</span> and the errors.
        </>
      ),
    });
  } else {
    steps.push({
      key: "result",
      icon: Check,
      title: "Done",
      state: "pass",
      body: outcome === "retried" ? "Passes the schema on the second read." : "Passes the schema on the first read.",
    });
  }
  return steps;
}

const nodeStyles: Record<NodeState, string> = {
  waiting: "border-border bg-muted/40 text-muted-foreground",
  active: "border-primary/60 bg-primary/15 text-primary",
  pass: "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300",
  fail: "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/50 dark:bg-rose-500/15 dark:text-rose-300",
  review: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-300",
  skipped: "border-dashed border-border bg-transparent text-muted-foreground",
};

const railStyles: Record<NodeState, string> = {
  waiting: "bg-border",
  active: "bg-primary/60",
  pass: "bg-emerald-400",
  fail: "bg-rose-400",
  review: "bg-amber-400",
  skipped: "bg-border",
};

export function PipelineView({
  attempts,
  outcome,
  filename,
  running = false,
  replayKey,
  reviewMessage,
  onFinished,
  onStep,
}: {
  attempts: PipelineAttempt[];
  outcome: PipelineOutcome;
  filename: string;
  running?: boolean;
  replayKey?: string | number;
  reviewMessage?: React.ReactNode;
  // Called once the last step is on screen.
  onFinished?: () => void;
  // Told how many steps are on screen.
  onStep?: (shown: number) => void;
}): React.JSX.Element {
  const reduce = useReducedMotion() ?? false;
  const steps = running ? [] : buildSteps(attempts, outcome, filename, reduce, reviewMessage);
  const [shown, setShown] = useState(reduce ? steps.length : 0);

  useEffect(() => {
    if (running) {
      setShown(0);
      return;
    }
    if (reduce) {
      setShown(steps.length);
      return;
    }
    setShown(1);
    const timers = Array.from({ length: steps.length - 1 }, (_, i) =>
      setTimeout(() => setShown(i + 2), STEP_MS * (i + 1)),
    );
    return () => timers.forEach(clearTimeout);
    // replayKey restarts the sequence for a new result.
  }, [running, reduce, replayKey, steps.length]);

  useEffect(() => {
    if (!running && steps.length > 0 && shown >= steps.length) onFinished?.();
  }, [running, shown, steps.length, onFinished]);

  useEffect(() => {
    onStep?.(running ? 0 : shown);
  }, [running, shown, onStep]);

  const labels = ["Read", "Check", "Retry", "Result"];
  const railNodes: { label: string; state: NodeState }[] = running
    ? labels.map((label, i) => ({ label, state: i === 0 ? "active" : "waiting" }))
    : labels.map((label) => {
        const step =
          label === "Result" ? steps.find((s) => s.key === "result") : steps.find((s) => s.title === label);
        if (!step) return { label, state: "skipped" as NodeState };
        const index = steps.indexOf(step);
        if (index >= shown) return { label, state: index === shown ? "active" : "waiting" };
        return { label: step.title, state: step.state };
      });

  return (
    <div className="flex flex-col gap-5" aria-live="polite">
      <ol className="grid grid-cols-4 gap-1" aria-label="Pipeline progress">
        {railNodes.map((node, i) => (
          <li key={i} className="relative flex flex-col items-center gap-1.5 text-center">
            {i > 0 && (
              <span className="absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 overflow-hidden bg-border" aria-hidden>
                <motion.span
                  className={`block h-full origin-left ${railStyles[node.state]}`}
                  initial={false}
                  animate={{ scaleX: node.state === "waiting" ? 0 : 1 }}
                  transition={{ duration: reduce ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
                />
              </span>
            )}
            {/* The track runs from centre to centre. Several node fills are
                see-through, so an opaque disc sits under each node to hide it. */}
            <span className="relative z-10 rounded-full bg-card">
              <motion.span
                className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold transition-colors duration-300 ${nodeStyles[node.state]}`}
                animate={node.state === "active" && !reduce ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                transition={node.state === "active" ? { repeat: Infinity, duration: 1.1 } : { duration: 0.2 }}
              >
                {node.state === "pass" ? (
                  <Check className="h-4 w-4" />
                ) : node.state === "fail" ? (
                  <X className="h-4 w-4" />
                ) : node.state === "review" ? (
                  <Inbox className="h-4 w-4" />
                ) : (
                  i + 1
                )}
              </motion.span>
            </span>
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{node.label}</span>
          </li>
        ))}
      </ol>

      {running ? (
        <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-muted-foreground">
          <motion.span
            className="h-2 w-2 rounded-full bg-primary"
            animate={reduce ? undefined : { opacity: [1, 0.3, 1] }}
            transition={{ repeat: Infinity, duration: 1 }}
          />
          Reading <span className="font-mono text-foreground">{filename}</span>
        </div>
      ) : (
        <ol className="flex flex-col gap-3">
          {steps.slice(0, shown).map((step) => {
            const Icon = step.icon;
            return (
              <motion.li
                key={`${replayKey ?? ""}-${step.key}`}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="flex gap-3"
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${nodeStyles[step.state]}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">{step.title}</p>
                  <div className="mt-0.5">{step.body}</div>
                </div>
              </motion.li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
