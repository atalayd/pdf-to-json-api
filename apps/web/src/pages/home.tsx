import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import {
  motion,
  useScroll,
  useTransform,
  useMotionValue,
  useSpring,
  useInView,
  useReducedMotion,
  type Variants,
} from "framer-motion";
import {
  ArrowRight,
  Terminal,
  FileText,
  Code2,
  ShieldCheck,
  RotateCcw,
  Inbox,
  History,
  KeyRound,
  CheckCircle2,
  UploadCloud,
  AlertCircle,
  Share2,
} from "lucide-react";
import { PipelineView } from "@/components/pipeline/PipelineView";
import { outcomeOf, type PipelineAttempt } from "@/lib/outcome";
import { useSession } from "@/lib/session";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type DemoExtractResponse = {
  id: string;
  documentType: string | null;
  pages: number;
  latencyMs: number;
  data: Record<string, unknown> | null;
  schemaName: string;
  schemaValid: boolean | null;
  validationErrors: string[] | null;
  attempts?: PipelineAttempt[];
};

const HERO_SAMPLES = [
  { id: "invoice", label: "Invoice" },
  { id: "bank-statement", label: "Bank statement" },
  { id: "trade-confirmation", label: "Trade confirmation" },
] as const;

type DemoState =
  | { kind: "idle" }
  | { kind: "loading"; filename: string }
  | { kind: "error"; message: string }
  | { kind: "done"; filename: string; result: DemoExtractResponse };

// The JSON the demo call returned, shown next to the pipeline so a visitor
// sees what actually comes back. It waits for the pipeline steps to play out.
function ResponsePanel({ state, runs }: { state: DemoState; runs: number }) {
  const reduce = useReducedMotion() ?? false;
  const done = state.kind === "done" ? state.result : null;
  const steps = (done?.attempts?.length ?? 1) + 2;
  // The answer shows up when the pipeline beside it reaches its last step.
  const reveal = {
    initial: reduce ? false : { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, delay: reduce ? 0 : (steps - 1) * 0.65 },
  } as const;
  return (
    <div className="flex min-w-0 flex-col border-t border-white/10 bg-black/30 lg:border-l lg:border-t-0">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 text-xs font-mono">
        <span className="text-zinc-400">response.data</span>
        {done && done.schemaValid !== null && (
          <motion.span
            key={runs}
            {...reveal}
            className={`rounded-full border px-2 py-0.5 ${
              done.schemaValid
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                : "border-amber-400/30 bg-amber-400/10 text-amber-300"
            }`}
          >
            schemaValid: {String(done.schemaValid)}
          </motion.span>
        )}
      </div>
      {done ? (
        <motion.pre
          key={runs}
          {...reveal}
          className="max-h-[260px] flex-1 overflow-auto p-4 text-[12px] leading-5 font-mono text-emerald-300/90 lg:max-h-[420px]"
        >
          {JSON.stringify(done.data, null, 2)}
        </motion.pre>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-xs font-mono text-zinc-500">
          {state.kind === "error" ? "No data returned." : "Waiting for the model"}
        </div>
      )}
    </div>
  );
}

// The landing page demo. It runs the bank statement sample as soon as it
// scrolls into view, so the first thing a visitor sees is a failed check
// being fixed by the retry.
function HeroDemo() {
  const [active, setActive] = useState<string>("bank-statement");
  const [state, setState] = useState<DemoState>({ kind: "idle" });
  const [runs, setRuns] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  const send = useCallback(async (file: Blob, filename: string) => {
    setState({ kind: "loading", filename });
    try {
      const fd = new FormData();
      fd.append("file", file, filename);
      const res = await fetch(`${basePath}/api/demo/extract`, { method: "POST", body: fd });
      const body: unknown = await res.json().catch(() => ({}));
      if (!res.ok) {
        const error = (body as { error?: unknown }).error;
        setState({
          kind: "error",
          message: typeof error === "string" ? error : `Extraction failed (HTTP ${res.status}).`,
        });
        return;
      }
      setRuns((n) => n + 1);
      setState({ kind: "done", filename, result: body as DemoExtractResponse });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Network error" });
    }
  }, []);

  const runSample = useCallback(
    async (id: string) => {
      setActive(id);
      const filename = `${id}.pdf`;
      setState({ kind: "loading", filename });
      const res = await fetch(`${basePath}/api/samples/${id}/pdf`).catch(() => null);
      if (!res || !res.ok) {
        setState({ kind: "error", message: "Could not load the sample PDF." });
        return;
      }
      await send(await res.blob(), filename);
    },
    [send],
  );

  useEffect(() => {
    if (inView) void runSample("bank-statement");
  }, [inView, runSample]);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setActive("");
    void send(f, f.name);
  };

  const attempts = state.kind === "done" ? (state.result.attempts ?? []) : [];
  // The landing demo stores nothing, but its last step shows where a failed
  // document goes in the app (the review queue), so it never ends on Returned.
  const outcome = outcomeOf(attempts, null);

  return (
    <div ref={ref} className="dark relative">
      <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-cyan-500/15 via-indigo-500/8 to-purple-500/15 blur-2xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/85 text-foreground shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-white/[0.02] px-4 py-3 sm:gap-2">
          <span className="w-full pb-1 text-xs font-mono text-zinc-400 sm:mr-auto sm:w-auto sm:pb-0">Live demo</span>
          {HERO_SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={active === s.id}
              onClick={() => void runSample(s.id)}
              disabled={state.kind === "loading"}
              className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-wait sm:px-2.5 ${
                active === s.id ? "bg-white/10 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="grid min-h-[300px] grid-cols-1 lg:grid-cols-2">
          <div className="min-w-0 p-4 sm:p-5">
            {state.kind === "error" ? (
              <div className="flex items-start gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 text-amber-200">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <p className="text-sm">{state.message}</p>
              </div>
            ) : state.kind === "idle" ? (
              <PipelineView running attempts={[]} outcome="unchecked" filename="bank-statement.pdf" />
            ) : (
              <PipelineView
                running={state.kind === "loading"}
                attempts={attempts}
                outcome={outcome === "returned" ? "review" : outcome}
                filename={state.filename}
                replayKey={runs}
                reviewMessage="Still wrong after the retry. In the app it waits in the review queue for a person to fix, and nothing is billed while it waits."
              />
            )}
          </div>
          <ResponsePanel state={state} runs={runs} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/[0.02] px-4 py-3">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 text-sm text-zinc-300 underline-offset-4 hover:underline"
          >
            <UploadCloud className="h-4 w-4" /> Try your own PDF
          </button>
          <input ref={inputRef} type="file" accept="application/pdf" className="hidden" onChange={onPick} />
          {state.kind === "done" && (
            <Link
              href={`/result/${encodeURIComponent(state.result.id)}`}
              className="inline-flex items-center gap-2 text-sm text-zinc-300 underline-offset-4 hover:underline"
            >
              <Share2 className="h-4 w-4" /> See the JSON
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 28 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } },
};

const stagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
};

function MeshBackground() {
  const { scrollYProgress } = useScroll();
  const y1 = useTransform(scrollYProgress, [0, 1], ["0%", "30%"]);
  const y2 = useTransform(scrollYProgress, [0, 1], ["0%", "-25%"]);
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div
        className="absolute inset-0 opacity-[0.025]"
        style={{
          backgroundImage:
            "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse at 50% 0%, black, transparent 70%)",
        }}
      />
      <motion.div
        style={{ y: y1 }}
        className="absolute -top-40 left-1/2 h-[700px] w-[700px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(34,211,238,0.35),transparent)] blur-3xl"
      />
      <motion.div
        style={{ y: y2 }}
        className="absolute top-[40%] -left-40 h-[500px] w-[500px] rounded-full bg-[radial-gradient(closest-side,rgba(99,102,241,0.30),transparent)] blur-3xl"
      />
      <motion.div
        style={{ y: y1 }}
        className="absolute top-[55%] -right-40 h-[500px] w-[500px] rounded-full bg-[radial-gradient(closest-side,rgba(168,85,247,0.25),transparent)] blur-3xl"
      />
    </div>
  );
}

function MagneticButton({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 220, damping: 18, mass: 0.4 });
  const sy = useSpring(y, { stiffness: 220, damping: 18, mass: 0.4 });

  function handleMove(e: React.MouseEvent) {
    const el = ref.current;
    if (!el || reduce) return;
    const r = el.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * 0.18);
    y.set((e.clientY - (r.top + r.height / 2)) * 0.25);
  }
  function reset() {
    x.set(0);
    y.set(0);
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={reset}
      style={{ x: sx, y: sy }}
      className={`relative inline-block ${className}`}
    >
      <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-cyan-400 via-sky-500 to-indigo-500 opacity-60 blur-xl transition-opacity duration-300 group-hover:opacity-100" />
      {children}
    </motion.div>
  );
}

function GlowCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const [pos, setPos] = useState({ x: -200, y: -200 });
  return (
    <div
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPos({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}
      onMouseLeave={() => setPos({ x: -200, y: -200 })}
      className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-xl transition-colors hover:border-white/20 ${className}`}
    >
      <div
        className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(360px circle at ${pos.x}px ${pos.y}px, rgba(34,211,238,0.12), transparent 40%)`,
        }}
      />
      {children}
    </div>
  );
}

function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });
  return (
    <motion.div
      ref={ref}
      initial="hidden"
      animate={inView ? "visible" : "hidden"}
      variants={fadeUp}
      transition={{ delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function AnimatedCounter({ to, duration = 1.4 }: { to: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion() ?? false;
  const [val, setVal] = useState(reduce ? to : 0);
  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      setVal(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / (duration * 1000));
      setVal(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, duration, reduce]);
  return (
    <span ref={ref} className="tabular-nums">
      {val}
    </span>
  );
}

// Locally the examples point at the server serving this page, which may not be
// on the default port. Anywhere else they show the default local address.
function localOrigin(): string {
  const { hostname, origin } = window.location;
  return hostname === "localhost" || hostname === "127.0.0.1" ? origin : "http://localhost:3400";
}

type SnippetTab = "curl" | "node" | "python";
const SNIPPET_TABS: SnippetTab[] = ["curl", "node", "python"];

const snippet = (tab: SnippetTab, origin: string): string => ({
  curl: `curl ${origin}/api/v1/extract \\
  -H "Authorization: Bearer sk_test_..." \\
  -F "file=@samples/bank-statement.pdf" \\
  -F "schema=<samples/bank-statement.schema.json"`,
  node: `import { readFile } from "node:fs/promises";

const form = new FormData();
const pdf = await readFile("samples/invoice.pdf");
form.append("file", new Blob([pdf], { type: "application/pdf" }), "invoice.pdf");
form.append("schema", await readFile("samples/invoice.schema.json", "utf8"));

const res = await fetch("${origin}/api/v1/extract", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.PDF_TO_JSON_KEY}\` },
  body: form,
});
const { data, schemaValid } = await res.json();`,
  python: `import os, requests

res = requests.post(
    "${origin}/api/v1/extract",
    headers={"Authorization": f"Bearer {os.environ['PDF_TO_JSON_KEY']}"},
    files={"file": ("invoice.pdf", open("samples/invoice.pdf", "rb"), "application/pdf")},
    data={"schema": open("samples/invoice.schema.json").read()},
)
print(res.json()["data"])`,
})[tab];

const RESPONSE = `{
  "documentType": "bank_statement",
  "schemaValid": true,
  "retryCount": 1,
  "data": {
    "bankName": "First Example Bank",
    "statementPeriod": { "start": "2026-03-01", "end": "2026-03-31" },
    "closingBalance": 3703.4,
    "transactions": [ ... ]
  }
}`;

function CodeWindow() {
  const [tab, setTab] = useState<SnippetTab>("curl");
  return (
    <div className="relative">
      <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-cyan-500/20 via-indigo-500/10 to-purple-500/20 blur-2xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/80 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-white/[0.02] px-4 py-3">
          <div className="flex gap-1 rounded-lg border border-white/10 bg-black/40 p-1 text-xs" role="tablist">
            {SNIPPET_TABS.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1 font-mono transition-colors ${
                  tab === t ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <span className="ml-auto text-xs font-mono text-zinc-500">POST /api/v1/extract</span>
        </div>
        <motion.pre
          key={tab}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="overflow-x-auto p-5 text-[12.5px] leading-6 font-mono text-zinc-300"
        >
          {snippet(tab, localOrigin())}
        </motion.pre>
        <div className="border-t border-white/10 bg-black/40 p-5">
          <div className="mb-2 flex items-center gap-2 text-xs font-mono text-zinc-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            200 OK · X-Schema-Validation: valid
          </div>
          <pre className="overflow-x-auto text-[12.5px] leading-6 font-mono text-emerald-300/90">{RESPONSE}</pre>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  {
    icon: FileText,
    title: "Read",
    text: "The model reads the PDF and answers in JSON, shaped by the schema you sent.",
  },
  {
    icon: ShieldCheck,
    title: "Check",
    text: "The answer is validated against the JSON Schema. Draft-07 and 2020-12 both work.",
  },
  {
    icon: RotateCcw,
    title: "Retry",
    text: "If a field breaks the schema, the exact errors go back to the model for one more try.",
  },
  {
    icon: Inbox,
    title: "Review",
    text: "If it is still wrong, it waits in a review queue for a person to fix. Nothing is billed while it waits.",
  },
];

// What the trade confirmation sample leaves behind, in the same words the
// app's audit trail uses.
const AUDIT_PREVIEW = [
  { title: "Read 1", text: "Failed: /settlementDate must be string", tone: "bg-rose-400" },
  { title: "Read 2 (errors sent back)", text: "Failed again", tone: "bg-rose-400" },
  { title: "Sent to review", text: "Waiting for a person", tone: "bg-amber-400" },
  { title: "Approved", text: "Changed settlementDate", tone: "bg-emerald-400" },
];

function AuditPreview() {
  const reduce = useReducedMotion() ?? false;
  return (
    <motion.ol
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: "-60px" }}
      variants={{ hidden: {}, visible: { transition: { staggerChildren: reduce ? 0 : 0.18, delayChildren: 0.2 } } }}
      className="relative mt-auto space-y-3 border-l border-white/10 pl-4"
    >
      {AUDIT_PREVIEW.map((row) => (
        <motion.li
          key={row.title}
          variants={{
            hidden: reduce ? { opacity: 1 } : { opacity: 0, x: -6 },
            visible: { opacity: 1, x: 0, transition: { duration: 0.3 } },
          }}
          className="relative text-xs"
        >
          <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-zinc-950 ${row.tone}`} />
          <p className="font-medium text-zinc-200">{row.title}</p>
          <p className="font-mono text-zinc-500">{row.text}</p>
        </motion.li>
      ))}
    </motion.ol>
  );
}

function PipelineSteps() {
  const reduce = useReducedMotion() ?? false;
  return (
    <motion.ol
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: "-100px" }}
      variants={stagger}
      className="relative grid gap-4 md:grid-cols-4"
    >
      <motion.span
        aria-hidden
        className="absolute left-0 right-0 top-[38px] hidden h-px origin-left bg-gradient-to-r from-cyan-400/60 via-sky-400/60 to-amber-400/60 md:block"
        initial={{ scaleX: reduce ? 1 : 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: reduce ? 0 : 1.2, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
      />
      {STEPS.map((step, i) => {
        const Icon = step.icon;
        return (
          <motion.li key={step.title} variants={fadeUp}>
            <GlowCard className="h-full p-6">
              <span className="relative z-10 mb-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-zinc-950 text-cyan-300">
                <Icon className="h-4 w-4" />
              </span>
              <p className="mb-1 font-mono text-xs text-zinc-500">0{i + 1}</p>
              <h3 className="mb-2 text-lg font-semibold tracking-tight text-white">{step.title}</h3>
              <p className="text-sm leading-relaxed text-zinc-400">{step.text}</p>
            </GlowCard>
          </motion.li>
        );
      })}
    </motion.ol>
  );
}

export function Home() {
  const { mode } = useSession();
  const appHref = mode === "demo" ? "/playground" : "/sign-up";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#09090b] text-zinc-100 antialiased selection:bg-cyan-400/30">
      <MeshBackground />

      <motion.header
        initial={{ y: -24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="sticky top-0 z-50 border-b border-white/5 bg-[#09090b]/60 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-8 w-8" />
            <span className="font-mono text-lg font-bold tracking-tight text-white sm:text-xl">pdf-to-json</span>
          </Link>
          <nav className="hidden items-center gap-8 text-sm text-zinc-400 md:flex">
            <a href="#how" className="transition-colors hover:text-white">How it works</a>
            <a href="#api" className="transition-colors hover:text-white">API</a>
            <Link href="/docs" className="transition-colors hover:text-white">Docs</Link>
          </nav>
          <div className="flex items-center gap-3">
            {mode === "clerk" && (
              <Link href="/sign-in" className="text-sm font-medium text-zinc-300 transition-colors hover:text-white">
                Sign in
              </Link>
            )}
            <Link
              href={appHref}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-b from-cyan-400 to-cyan-500 px-4 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-200 hover:scale-[1.02]"
            >
              Open the app
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </motion.header>

      <section className="relative px-4 pt-16 pb-24 sm:px-6 md:pt-28 md:pb-32">
        <div className="mx-auto max-w-5xl text-center">
          <motion.div initial="hidden" animate="visible" variants={stagger}>
            <motion.div variants={fadeUp} className="mb-8 flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 py-1.5 text-xs font-mono text-zinc-300 backdrop-blur-xl">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400" />
                </span>
                {mode === "demo" ? "Running locally in demo mode, no keys needed" : "Schema-checked extraction"}
              </div>
            </motion.div>

            <motion.h1
              variants={fadeUp}
              className="mb-6 text-balance bg-gradient-to-b from-white via-white to-white/60 bg-clip-text text-[2.6rem] font-bold leading-[0.98] tracking-[-0.04em] text-transparent sm:text-[3.5rem] md:text-[4.75rem]"
            >
              PDFs to JSON.
              <span className="block text-balance pb-[0.1em] bg-gradient-to-r from-cyan-300 via-sky-400 to-indigo-400 bg-clip-text text-transparent">
                Checked against your schema.
              </span>
            </motion.h1>

            <motion.p
              variants={fadeUp}
              className="mx-auto mb-10 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg md:text-xl"
            >
              Send a PDF and a JSON Schema. The answer is validated before you get it. A failed check gets one
              retry with the errors sent back, and anything still wrong waits for a person in the review queue.
            </motion.p>

            <motion.div variants={fadeUp} className="flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Link href={appHref}>
                <MagneticButton className="group">
                  <span className="relative inline-flex h-14 items-center gap-2 rounded-2xl bg-gradient-to-b from-cyan-400 to-cyan-500 px-8 text-base font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-200 hover:scale-[1.02]">
                    Run the samples
                    <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                  </span>
                </MagneticButton>
              </Link>
              <Link
                href="/docs"
                className="group inline-flex h-14 items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.03] px-8 text-base font-medium text-white backdrop-blur-xl transition-all hover:border-white/30 hover:bg-white/[0.06]"
              >
                <Terminal className="h-4 w-4 text-zinc-400 transition-colors group-hover:text-cyan-300" />
                Read the docs
              </Link>
            </motion.div>

            {mode === "demo" && (
              <motion.p variants={fadeUp} className="mt-6 text-xs text-zinc-500">
                Demo mode uses a mock model and three made-up PDFs. Add an OpenAI key to read your own files.
              </motion.p>
            )}
          </motion.div>
        </div>

        <Reveal delay={0.15} className="mx-auto mt-16 max-w-6xl">
          <HeroDemo />
        </Reveal>
      </section>

      <section id="how" className="scroll-mt-20 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mx-auto mb-14 max-w-2xl text-center">
            <h2 className="bg-gradient-to-b from-white to-white/70 bg-clip-text pb-[0.1em] text-4xl font-bold tracking-[-0.03em] text-transparent md:text-5xl">
              What happens to each PDF
            </h2>
            <p className="mt-4 text-zinc-400">
              The same path runs for the playground, the API and bulk uploads. Each step is written to the
              extraction's audit trail.
            </p>
          </Reveal>
          <PipelineSteps />
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6">
        <Reveal className="mx-auto grid max-w-5xl grid-cols-2 gap-8 md:grid-cols-4">
          {[
            { v: 1, l: "retry, with the errors sent back" },
            { v: 5, l: "built-in schemas" },
            { v: 3, l: "sample PDFs to try" },
            { v: 0, l: "API keys needed for the demo" },
          ].map((s, i) => (
            <Reveal key={s.l} delay={i * 0.05} className="text-center">
              <div className="bg-gradient-to-br from-white to-zinc-500 bg-clip-text text-5xl font-bold tracking-tight text-transparent">
                <AnimatedCounter to={s.v} />
              </div>
              <div className="mt-2 text-sm text-zinc-500">{s.l}</div>
            </Reveal>
          ))}
        </Reveal>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: "-100px" }}
          variants={stagger}
          className="mx-auto grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-6"
        >
          <motion.div variants={fadeUp} className="md:col-span-4">
            <GlowCard className="h-full p-8">
              <Code2 className="mb-5 h-7 w-7 text-cyan-300" />
              <h3 className="mb-2 text-2xl font-semibold tracking-tight text-white">Bring your own schema</h3>
              <p className="mb-6 max-w-md text-zinc-400">
                Pass any JSON Schema with the request, or save one and reuse it by name. Five schemas ship with
                the app: invoice, receipt, lease, bank statement and trade confirmation.
              </p>
              <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black/40 p-4 text-xs font-mono leading-6 text-zinc-300">{`"settlementDate": { "type": "string", "format": "date" },
"side": { "enum": ["BUY", "SELL"] },
"quantity": { "type": "integer", "minimum": 1 }`}</pre>
            </GlowCard>
          </motion.div>
          <motion.div variants={fadeUp} className="md:col-span-2">
            <GlowCard className="flex h-full flex-col gap-5 p-8">
              <History className="h-7 w-7 text-cyan-300" />
              <div>
                <h3 className="text-xl font-semibold tracking-tight text-white">Audit trail</h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Every read, check, claim and approval is stored with who did it and which fields changed.
                </p>
              </div>
              <AuditPreview />
            </GlowCard>
          </motion.div>
          <motion.div variants={fadeUp} className="md:col-span-2">
            <GlowCard className="flex h-full flex-col justify-between gap-6 p-8">
              <Inbox className="h-7 w-7 text-cyan-300" />
              <div>
                <h3 className="text-xl font-semibold tracking-tight text-white">Review queue</h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Reviewers claim an item, fix the JSON and approve. The fix has to pass the same schema check. Over the API, each key decides whether its failures come here.
                </p>
              </div>
            </GlowCard>
          </motion.div>
          <motion.div variants={fadeUp} className="md:col-span-4">
            <GlowCard className="h-full p-8">
              <KeyRound className="mb-5 h-7 w-7 text-cyan-300" />
              <h3 className="mb-2 text-2xl font-semibold tracking-tight text-white">Keys, limits and webhooks</h3>
              <p className="max-w-md text-zinc-400">
                API keys with per-minute limits and monthly caps, signed webhooks when an extraction finishes,
                bulk uploads, and an OpenAPI spec for generating clients.
              </p>
            </GlowCard>
          </motion.div>
        </motion.div>
      </section>

      <section id="api" className="scroll-mt-20 px-4 py-20 sm:px-6">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 lg:grid-cols-2 lg:items-center">
          <Reveal>
            <h2 className="mb-6 bg-gradient-to-b from-white to-white/70 bg-clip-text text-4xl font-bold tracking-[-0.03em] text-transparent md:text-5xl">
              One request
            </h2>
            <p className="mb-8 text-lg leading-relaxed text-zinc-400">
              Multipart upload with a bearer key. The response says whether the data passed the schema, how
              many reads it took, and what is still wrong if it did not.
            </p>
            <ul className="space-y-4">
              {[
                "X-Schema-Validation header on every response",
                "Validation errors as JSON pointers, like /closingBalance",
                "Keys made in demo mode start with sk_test_",
                "OpenAPI spec served at /api/openapi.yaml",
              ].map((line) => (
                <li key={line} className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" />
                  <span className="text-zinc-300">{line}</span>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.15}>
            <CodeWindow />
          </Reveal>
        </div>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <Reveal className="mx-auto max-w-5xl">
          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-white/[0.02] to-white/[0.04] p-8 backdrop-blur-xl md:p-14">
            <div className="pointer-events-none absolute -top-40 left-1/2 h-[400px] w-[700px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(34,211,238,0.25),transparent)] blur-3xl" />
            <div className="relative grid grid-cols-1 gap-10 md:grid-cols-2 md:items-center">
              <div>
                <h3 className="mb-4 text-3xl font-bold tracking-[-0.02em] text-white md:text-4xl">Run it yourself</h3>
                <p className="text-zinc-400">
                  Node 22 and pnpm. The database is embedded, so there is nothing else to install. Add keys later
                  for a real model, sign-in and billing.
                </p>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-5 text-sm font-mono leading-7 text-zinc-300">
                <span className="text-zinc-500">$</span> pnpm install{"\n"}
                <span className="text-zinc-500">$</span> pnpm start{"\n"}
                <span className="text-emerald-300/90">Ready on {localOrigin()}</span>
              </pre>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-white/5 px-4 py-10 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-sm text-zinc-500 sm:flex-row">
          <div className="flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-5 w-5 opacity-60" />
            <span>PDF to JSON API · MIT licence</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/docs" className="transition-colors hover:text-white">Docs</Link>
            <Link href={appHref} className="transition-colors hover:text-white">Open the app</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
