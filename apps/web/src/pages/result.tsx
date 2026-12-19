import React, { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { ArrowRight, FileJson, ShieldCheck, ShieldAlert, AlertCircle, Clock, FileText } from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

interface DemoStoredResult {
  id: string;
  filename: string;
  documentType: string | null;
  pages: number;
  latencyMs: number;
  data: Record<string, unknown> | null;
  schemaName: string;
  schemaValid: boolean | null;
  validationErrors: string[] | null;
  createdAt: number;
}

// Stop trying to render an unbounded JSON blob in a single <pre>: a 2MB
// payload can freeze the tab. Stringify, then if it's larger than this cap,
// surface a truncated preview plus a download fallback.
const JSON_RENDER_LIMIT_CHARS = 50_000;

function ResultJson({ data }: { data: Record<string, unknown> | null }) {
  const pretty = JSON.stringify(data ?? {}, null, 2);
  const oversize = pretty.length > JSON_RENDER_LIMIT_CHARS;
  const display = oversize
    ? `${pretty.slice(0, JSON_RENDER_LIMIT_CHARS)}\n\n… (truncated, ${(
        pretty.length - JSON_RENDER_LIMIT_CHARS
      ).toLocaleString()} more characters)`
    : pretty;

  const download = () => {
    const blob = new Blob([pretty], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "extraction-result.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {oversize && (
        <div className="flex items-center justify-between border-b border-white/10 bg-amber-500/5 px-4 py-2 text-xs text-amber-200">
          <span>
            Result is large ({(pretty.length / 1024).toFixed(0)} KB), so the preview is cut short.
          </span>
          <button
            type="button"
            onClick={download}
            className="rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-amber-100 hover:bg-amber-500/20"
          >
            Download full JSON
          </button>
        </div>
      )}
      <pre className="max-h-[60vh] overflow-auto p-5 text-[13px] leading-6 font-mono text-emerald-300/90">
        {display}
      </pre>
    </>
  );
}

/**
 * Public, no-auth viewer for a demo extraction shared via /result/:id.
 *
 * The id is the same `demo_*` token returned by POST /api/demo/extract.
 * The backing store is in-memory + 24h TTL (lib/demoStore.ts), so an
 * expired or unknown id renders a friendly "expired" state with a CTA to
 * try the demo again — a deliberate part of the viral loop.
 */
export function Result() {
  const [match, params] = useRoute<{ id: string }>("/result/:id");
  const id = match ? params!.id : null;
  const [data, setData] = useState<DemoStoredResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`${basePath}/api/demo/result/${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setError("This shared result has expired or could not be found. Demo links live for 24 hours.");
          return;
        }
        if (!res.ok) {
          setError(`Failed to load result (HTTP ${res.status}).`);
          return;
        }
        const body = (await res.json()) as DemoStoredResult;
        setData(body);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#09090b] text-zinc-100 antialiased">
      {/* Subtle grid background, matches the marketing pages */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 opacity-[0.025]"
        style={{
          backgroundImage:
            "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
          backgroundSize: "64px 64px",
        }}
      />

      <header className="sticky top-0 z-50 border-b border-white/5 bg-[#09090b]/60 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2">
            <img src={`${basePath}/logo.svg`} alt="" className="h-7 w-7" />
            <span className="font-mono text-lg font-bold tracking-tight text-white">pdf-to-json</span>
            <span className="ml-2 hidden rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400 sm:inline">
              Shared demo
            </span>
          </Link>
          <Link href="/playground">
            <button className="inline-flex h-9 items-center gap-2 rounded-lg bg-gradient-to-b from-cyan-400 to-cyan-500 px-4 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-200 hover:scale-[1.02]">
              Open the playground
              <ArrowRight className="h-4 w-4" />
            </button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-6">
          <h1 className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-3xl font-bold tracking-tight text-transparent md:text-4xl">
            Shared extraction
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            A read-only view of one extraction from the landing page demo. Anyone with this link can see it.
          </p>
        </div>

        {loading && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-12 text-center text-zinc-400">
            <FileJson className="mx-auto mb-3 h-8 w-8 opacity-60" />
            Loading result…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-8 text-amber-200">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <h3 className="text-base font-semibold">Result unavailable</h3>
                <p className="mt-1 text-sm text-amber-200/80">{error}</p>
                <Link href="/">
                  <button className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10">
                    Try the demo
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </Link>
              </div>
            </div>
          </div>
        )}

        {!loading && data && (
          <div className="space-y-6">
            {/* Summary card */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <div className="flex items-center gap-2 text-zinc-300">
                  <FileText className="h-4 w-4 text-zinc-500" />
                  <span className="font-medium">{data.filename}</span>
                </div>
                <span className="text-zinc-600">·</span>
                <div className="flex items-center gap-2 text-zinc-400">
                  <Clock className="h-4 w-4" /> {data.latencyMs}ms
                </div>
                <span className="text-zinc-600">·</span>
                <div className="text-zinc-400">{data.pages} page{data.pages !== 1 ? "s" : ""}</div>
                <span className="text-zinc-600">·</span>
                <div className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs text-zinc-300">
                  schema: {data.schemaName}
                </div>
                {data.schemaValid === true && (
                  <div className="ml-auto flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Schema validated
                  </div>
                )}
                {data.schemaValid === false && (
                  <div className="ml-auto flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300">
                    <ShieldAlert className="h-3.5 w-3.5" /> Schema mismatch
                  </div>
                )}
              </div>
            </div>

            {/* Result JSON */}
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.02] px-4 py-2.5 text-xs font-mono text-zinc-500">
                <span>data.json</span>
                <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wider">
                  read-only
                </span>
              </div>
              <ResultJson data={data.data} />
            </div>

            {data.schemaValid === false && data.validationErrors && data.validationErrors.length > 0 && (
              <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5 text-amber-200">
                <h4 className="text-sm font-semibold">Validation errors</h4>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs font-mono text-amber-200/90">
                  {data.validationErrors.slice(0, 12).map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                  {data.validationErrors.length > 12 && (
                    <li className="list-none italic opacity-70">
                      + {data.validationErrors.length - 12} more…
                    </li>
                  )}
                </ul>
              </div>
            )}

            {/* CTA */}
            <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/[0.04] p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-semibold text-white">Run your own PDFs</h3>
                  <p className="mt-1 text-sm text-zinc-400">
                    Bring a JSON Schema and get back JSON that has been checked against it.
                  </p>
                </div>
                <Link href="/sign-up">
                  <button className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-b from-cyan-400 to-cyan-500 px-5 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-200 hover:scale-[1.02]">
                    Get an API key
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
