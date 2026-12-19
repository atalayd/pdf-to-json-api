import React, { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileCode2,
  KeyRound,
  Server,
  Terminal,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function getApiOrigin(): string {
  if (typeof window === "undefined") return "http://localhost:3400";
  return window.location.origin;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          /* noop */
        }
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          Copy
        </>
      )}
    </button>
  );
}

function CodeCard({
  title,
  language,
  code,
  rightSlot,
}: {
  title: string;
  language: string;
  code: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/[0.02] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-mono text-zinc-400">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <span className="truncate">{title}</span>
          <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-500">
            {language}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {rightSlot}
          <CopyButton text={code} />
        </div>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-6 font-mono text-zinc-200">
        {code}
      </pre>
    </div>
  );
}

function SectionHeader({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div id={id} className="mb-8 scroll-mt-24">
      {eyebrow && (
        <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs font-mono text-cyan-300">
          {eyebrow}
        </div>
      )}
      <h2 className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-3xl font-bold tracking-[-0.02em] text-transparent md:text-4xl">
        {title}
      </h2>
      {children && <div className="mt-3 text-zinc-400">{children}</div>}
    </div>
  );
}

const NAV_LINKS: { id: string; label: string }[] = [
  { id: "quickstart", label: "Quickstart" },
  { id: "auth", label: "Authentication" },
  { id: "extract", label: "POST /v1/extract" },
  { id: "samples", label: "Code samples" },
  { id: "response", label: "Response shape" },
  { id: "errors", label: "Errors & limits" },
  { id: "openapi", label: "OpenAPI spec" },
];

export function Docs() {
  const apiOrigin = getApiOrigin();
  const baseUrl = `${apiOrigin}/api`;
  const openapiUrl = `${apiOrigin}/api/openapi.yaml`;

  const curlMultipart = useMemo(
    () => `curl -X POST ${baseUrl}/v1/extract \\
  -H "Authorization: Bearer $PDF_TO_JSON_KEY" \\
  -F "file=@invoice.pdf" \\
  -F "documentType=invoice"`,
    [baseUrl],
  );

  const curlJson = useMemo(
    () => `curl -X POST ${baseUrl}/v1/extract \\
  -H "Authorization: Bearer $PDF_TO_JSON_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "filename": "invoice.pdf",
    "fileBase64": "JVBERi0xLjQKJ...",
    "documentType": "invoice"
  }'`,
    [baseUrl],
  );

  const nodeMultipart = useMemo(
    () => `import fs from "node:fs";

const form = new FormData();
form.set(
  "file",
  new Blob([fs.readFileSync("invoice.pdf")], { type: "application/pdf" }),
  "invoice.pdf",
);
form.set("documentType", "invoice");

const res = await fetch("${baseUrl}/v1/extract", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.PDF_TO_JSON_KEY}\` },
  body: form,
});

if (!res.ok) throw new Error(\`pdf-to-json \${res.status}: \${await res.text()}\`);
const { id, data, latencyMs, costCents } = await res.json();
console.log(id, data);`,
    [baseUrl],
  );

  const nodeJson = useMemo(
    () => `import fs from "node:fs/promises";

const fileBase64 = (await fs.readFile("invoice.pdf")).toString("base64");

const res = await fetch("${baseUrl}/v1/extract", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.PDF_TO_JSON_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    filename: "invoice.pdf",
    fileBase64,
    documentType: "invoice",
    schemaJson: {
      type: "object",
      properties: {
        totalAmount: { type: "number" },
        vendorName: { type: "string" },
      },
      required: ["totalAmount", "vendorName"],
    },
  }),
});

const result = await res.json();
console.log(result);`,
    [baseUrl],
  );

  const pythonMultipart = useMemo(
    () => `import os
import requests

with open("invoice.pdf", "rb") as f:
    res = requests.post(
        "${baseUrl}/v1/extract",
        headers={"Authorization": f"Bearer {os.environ['PDF_TO_JSON_KEY']}"},
        files={"file": ("invoice.pdf", f, "application/pdf")},
        data={"documentType": "invoice"},
        timeout=60,
    )

res.raise_for_status()
print(res.json())`,
    [baseUrl],
  );

  const pythonJson = useMemo(
    () => `import base64
import os
import requests

with open("invoice.pdf", "rb") as f:
    file_b64 = base64.b64encode(f.read()).decode("ascii")

res = requests.post(
    "${baseUrl}/v1/extract",
    headers={
        "Authorization": f"Bearer {os.environ['PDF_TO_JSON_KEY']}",
        "Content-Type": "application/json",
    },
    json={
        "filename": "invoice.pdf",
        "fileBase64": file_b64,
        "documentType": "invoice",
    },
    timeout=60,
)

res.raise_for_status()
print(res.json())`,
    [baseUrl],
  );

  const responseSample = `{
  "id": "ext_y1_EzXHrxhIt52A6",
  "documentType": "invoice",
  "pages": 1,
  "latencyMs": 912,
  "costCents": 1,
  "data": {
    "invoiceNumber": "INV-2026-0042",
    "vendor": { "name": "Lumen & Ledger Paper Co." },
    "totalAmount": 556.2,
    "currency": "USD"
  },
  "schemaValid": true,
  "validationErrors": null,
  "retryCount": 0
}`;

  const errors: { code: string; name: string; meaning: string }[] = [
    { code: "400", name: "Bad Request", meaning: "Malformed body, invalid schema JSON, or missing file." },
    { code: "401", name: "Unauthorized", meaning: "Missing or invalid Bearer token. Use Authorization: Bearer sk_test_..." },
    { code: "402", name: "Payment Required", meaning: "Out of credits. Add credits on the Billing page to continue." },
    { code: "413", name: "Payload Too Large", meaning: "File exceeds the 10 MB upload limit." },
    { code: "415", name: "Unsupported Media Type", meaning: "Only PDF files are accepted on /v1/extract." },
    { code: "429", name: "Too Many Requests", meaning: "Per-key rate limit exceeded (60 req/min, burst 10). Retry after Retry-After seconds." },
    { code: "500", name: "Internal Error", meaning: "Extraction failed unexpectedly. Safe to retry idempotently." },
  ];

  const [tab, setTab] = useState<"curl" | "node" | "python">("curl");
  const [bodyTab, setBodyTab] = useState<"multipart" | "json">("multipart");

  const sample =
    tab === "curl"
      ? bodyTab === "multipart"
        ? curlMultipart
        : curlJson
      : tab === "node"
        ? bodyTab === "multipart"
          ? nodeMultipart
          : nodeJson
        : bodyTab === "multipart"
          ? pythonMultipart
          : pythonJson;

  return (
    <div className="relative min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-cyan-400/30">
      {/* Background mesh */}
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
        <div className="absolute -top-40 left-1/2 h-[700px] w-[700px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(34,211,238,0.20),transparent)] blur-3xl" />
      </div>

      {/* Nav */}
      <header className="sticky top-0 z-50 border-b border-white/5 bg-[#09090b]/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-8 w-8" />
            <span className="whitespace-nowrap font-mono text-lg font-bold tracking-tight text-white sm:text-xl">pdf-to-json</span>
            <span className="ml-2 hidden rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400 sm:inline">
              docs
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <a
              href={`${basePath}/api/openapi.yaml`}
              download="pdf-to-json-api-openapi.yaml"
              className="hidden h-9 items-center gap-2 rounded-lg border border-white/15 bg-white/[0.03] px-3 text-sm font-medium text-zinc-200 transition-colors hover:border-white/30 hover:bg-white/[0.06] sm:inline-flex"
            >
              <Download className="h-4 w-4" />
              Download OpenAPI
            </a>
            <Link href="/keys">
              <button className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-gradient-to-b from-cyan-400 to-cyan-500 px-3 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform hover:scale-[1.02]">
                Get an API key
                <ArrowRight className="h-4 w-4" />
              </button>
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-16">
        {/* Sidebar. On a phone the page is short enough to scroll, and the
            header already links home. */}
        <aside className="hidden min-w-0 lg:col-span-3 lg:block">
          <div className="lg:sticky lg:top-24">
            <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to home
            </Link>
            <nav className="space-y-1">
              {NAV_LINKS.map((l) => (
                <a
                  key={l.id}
                  href={`#${l.id}`}
                  className="block rounded-md px-3 py-1.5 text-sm text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
                >
                  {l.label}
                </a>
              ))}
            </nav>
            <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-mono text-cyan-300">
                <Download className="h-3.5 w-3.5" />
                OpenAPI 3.1
              </div>
              <p className="mb-3 text-xs text-zinc-400">
                Generate typed clients in any language with the full spec.
              </p>
              <a
                href={`${basePath}/api/openapi.yaml`}
                download="pdf-to-json-api-openapi.yaml"
                className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-md bg-white text-xs font-semibold text-zinc-950 transition-transform hover:scale-[1.01]"
              >
                <Download className="h-3.5 w-3.5" />
                Download YAML
              </a>
            </div>
          </div>
        </aside>

        {/* Content */}
        <main className="min-w-0 space-y-16 lg:col-span-9 lg:space-y-20">
          {/* Hero */}
          <section>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs font-mono text-cyan-300">
              <Terminal className="h-3 w-3" />
              Developer documentation
            </div>
            <h1 className="bg-gradient-to-b from-white via-white to-white/60 bg-clip-text text-4xl font-bold leading-[1.05] tracking-[-0.03em] text-transparent md:text-6xl">
              Quickstart
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-zinc-400">
              Send a PDF to one endpoint and get JSON back. Sign each request with
              an API key, and send the file as a form upload or as base64 inside a
              JSON body.
            </p>
          </section>

          {/* Quickstart steps */}
          <section id="quickstart" className="scroll-mt-24">
            <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                {
                  step: "01",
                  title: "Start the app",
                  body: "Run pnpm install, then pnpm start. Without keys it runs as one local demo user.",
                  cta: { href: "/playground", label: "Open the playground" },
                },
                {
                  step: "02",
                  title: "Create an API key",
                  body: "Make a key on the API keys page and store it as $PDF_TO_JSON_KEY.",
                  cta: { href: "/keys", label: "Open Keys" },
                },
                {
                  step: "03",
                  title: "POST a PDF",
                  body: "Send your first request to /v1/extract and parse the JSON response.",
                  cta: { href: "#extract", label: "See the call" },
                },
              ].map((s) => (
                <li
                  key={s.step}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl"
                >
                  <div className="mb-3 font-mono text-xs text-cyan-300">{s.step}</div>
                  <h3 className="mb-2 text-lg font-semibold tracking-tight text-white">
                    {s.title}
                  </h3>
                  <p className="mb-4 text-sm text-zinc-400">{s.body}</p>
                  {s.cta.href.startsWith("#") ? (
                    <a
                      href={s.cta.href}
                      className="inline-flex items-center gap-1 text-sm font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      {s.cta.label}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <Link
                      href={s.cta.href}
                      className="inline-flex items-center gap-1 text-sm font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      {s.cta.label}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>

          {/* Auth & base URL */}
          <section>
            <SectionHeader id="auth" eyebrow="Auth" title="Base URL & authentication">
              All requests are sent to a single base URL and authenticated with a
              Bearer token. Keep the key on your server and never ship it to a browser.
            </SectionHeader>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <div className="mb-2 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-500">
                  <Server className="h-3.5 w-3.5" />
                  Base URL
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-950/80 px-3 py-2.5 font-mono text-sm text-cyan-300">
                  <span className="truncate">{baseUrl}</span>
                  <CopyButton text={baseUrl} />
                </div>
                <p className="mt-3 text-xs text-zinc-500">
                  All endpoints documented here are relative to this base URL.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <div className="mb-2 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-500">
                  <KeyRound className="h-3.5 w-3.5" />
                  Authorization header
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-950/80 px-3 py-2.5 font-mono text-sm text-emerald-300">
                  <span className="truncate">Authorization: Bearer sk_test_...</span>
                  <CopyButton text="Authorization: Bearer sk_test_REPLACE_ME" />
                </div>
                <p className="mt-3 text-xs text-zinc-500">
                  Create a key on the{" "}
                  <Link href="/keys" className="text-cyan-300 hover:text-cyan-200">
                    API keys page
                  </Link>
                  . You see the full key only once, right after you create it.
                </p>
              </div>
            </div>
          </section>

          {/* Endpoint */}
          <section>
            <SectionHeader id="extract" eyebrow="Endpoint" title="POST /v1/extract">
              Upload a PDF and receive a structured JSON result. Send it as
              multipart for the smallest payload, or JSON with a base64 file when
              multipart isn't convenient.
            </SectionHeader>

            <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              <div className="grid grid-cols-1 gap-px bg-white/5 md:grid-cols-3">
                <div className="bg-[#09090b] p-5">
                  <div className="mb-1 text-xs font-mono uppercase tracking-wider text-zinc-500">Method</div>
                  <div className="font-mono text-sm text-emerald-300">POST</div>
                </div>
                <div className="bg-[#09090b] p-5 md:col-span-2">
                  <div className="mb-1 text-xs font-mono uppercase tracking-wider text-zinc-500">Path</div>
                  <div className="font-mono text-sm text-cyan-300">/v1/extract</div>
                </div>
                <div className="bg-[#09090b] p-5 md:col-span-3">
                  <div className="mb-3 text-xs font-mono uppercase tracking-wider text-zinc-500">Request body, either form</div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
                      <div className="mb-2 text-sm font-semibold text-white">multipart/form-data</div>
                      <ul className="space-y-1.5 text-sm text-zinc-400">
                        <li>
                          <code className="text-cyan-300">file</code>: the PDF (≤ 10 MB)
                        </li>
                        <li>
                          <code className="text-cyan-300">documentType</code>: optional hint
                          (<span className="font-mono text-xs">invoice, lease, receipt, contract, …</span>)
                        </li>
                        <li>
                          <code className="text-cyan-300">schema</code>: optional JSON-string schema
                        </li>
                      </ul>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
                      <div className="mb-2 text-sm font-semibold text-white">application/json</div>
                      <ul className="space-y-1.5 text-sm text-zinc-400">
                        <li>
                          <code className="text-cyan-300">filename</code>: string, required
                        </li>
                        <li>
                          <code className="text-cyan-300">fileBase64</code>: base64 PDF, required
                        </li>
                        <li>
                          <code className="text-cyan-300">documentType</code>: optional hint
                        </li>
                        <li>
                          <code className="text-cyan-300">schemaJson</code>: optional JSON object
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Code samples */}
          <section>
            <SectionHeader id="samples" eyebrow="Code" title="Code samples">
              Pick a language and how to send the file. Each example works as
              it is once you set <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">PDF_TO_JSON_KEY</code> to your key.
            </SectionHeader>

            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.03] p-1 text-xs">
                {(["curl", "node", "python"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`rounded-md px-3 py-1.5 font-mono transition-colors ${
                      tab === t ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.03] p-1 text-xs">
                {(["multipart", "json"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setBodyTab(t)}
                    className={`rounded-md px-3 py-1.5 font-mono transition-colors ${
                      bodyTab === t ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <CodeCard
              title={`${tab} · ${bodyTab}`}
              language={tab === "curl" ? "bash" : tab}
              code={sample}
            />
          </section>

          {/* Response */}
          <section>
            <SectionHeader id="response" eyebrow="Response" title="Response shape">
              A successful call returns <span className="font-mono text-sm text-emerald-300">200 OK</span> with
              metering metadata and the extracted <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">data</code> object.
              If you sent a schema, read <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">schemaValid</code> before
              you use <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">data</code>. It is{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs">true</code> when the first read or the retry passed, and{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs">false</code> when the retry failed too, with the reasons in{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">validationErrors</code>. On a key that sends
              failures to review, you get <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs">reviewStatus: "pending"</code> instead,
              and the corrected data comes later by webhook.
            </SectionHeader>

            <div className="mb-6 flex items-start gap-3 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.04] p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" />
              <div className="text-sm text-zinc-300">
                <strong className="text-white">When does <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">schemaValid</code> run?</strong>{" "}
                Send the schema as a real JSON object, either as the
                <code className="mx-1 rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">schemaJson</code>
                field on a JSON request, or as a JSON-stringified
                <code className="mx-1 rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">schema</code>
                field on a multipart request. Ajv validation only runs against full JSON Schemas; shorthand or non-schema strings are skipped and
                <code className="mx-1 rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">schemaValid</code>
                returns <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs">null</code>.
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
              <div className="lg:col-span-3">
                <CodeCard title="200 OK" language="json" code={responseSample} />
              </div>
              <div className="lg:col-span-2 space-y-3 text-sm">
                {[
                  { k: "id", v: "Stable extraction ID, e.g. ext_…" },
                  { k: "documentType", v: "Detected or echoed document type." },
                  { k: "pages", v: "Number of pages parsed." },
                  { k: "latencyMs", v: "End-to-end server latency, in ms." },
                  { k: "costCents", v: "Credits debited from your balance." },
                  { k: "data", v: "The structured JSON payload." },
                ].map((r) => (
                  <div
                    key={r.k}
                    className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5"
                  >
                    <code className="font-mono text-xs text-cyan-300">{r.k}</code>
                    <span className="text-right text-xs text-zinc-400">{r.v}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Errors */}
          <section>
            <SectionHeader id="errors" eyebrow="Errors" title="Errors & rate limits">
              All errors return a JSON body with an <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">error</code> field.
              By default a key allows <strong className="text-white">60 requests a minute</strong>, and up to 10 can arrive at once.{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">X-RateLimit-Limit</code> shows the per-minute
              figure, while <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">X-RateLimit-Remaining</code> counts
              what is left of those 10, so it reads 9 after your first call and refills by one each second. A 429 also carries{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">Retry-After</code>.
            </SectionHeader>

            <div className="overflow-hidden rounded-2xl border border-white/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.04] text-xs font-mono uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">When it happens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 bg-zinc-950/60">
                  {errors.map((e) => (
                    <tr key={e.code}>
                      <td className="px-4 py-3 font-mono text-sm text-amber-300">{e.code}</td>
                      <td className="px-4 py-3 text-zinc-200">{e.name}</td>
                      <td className="px-4 py-3 text-zinc-400">{e.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.04] p-4">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div className="text-sm text-zinc-300">
                <strong className="text-white">Idempotency:</strong> 5xx responses
                are safe to retry with the same payload. Successful extractions are
                billed once per <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs">id</code>.
              </div>
            </div>
          </section>

          {/* OpenAPI */}
          <section>
            <SectionHeader id="openapi" eyebrow="Spec" title="OpenAPI 3.1 download">
              The full machine-readable spec is one file. Use it with{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">openapi-generator</code>,{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">orval</code>,{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-cyan-300">heyapi</code>, Postman, or any
              language toolchain to generate typed clients.
            </SectionHeader>

            <div className="flex flex-col items-start gap-4 rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.05] to-white/[0.02] p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="font-mono text-sm text-cyan-300">pdf-to-json-api-openapi.yaml</div>
                <div className="mt-1 truncate text-xs text-zinc-500">{openapiUrl}</div>
              </div>
              <div className="flex items-center gap-2">
                <CopyButton text={openapiUrl} />
                <a
                  href={`${basePath}/api/openapi.yaml`}
                  download="pdf-to-json-api-openapi.yaml"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-zinc-950 transition-transform hover:scale-[1.02]"
                >
                  <Download className="h-4 w-4" />
                  Download OpenAPI
                </a>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              <CodeCard
                title="generate a typed Node client"
                language="bash"
                code={`npx @hey-api/openapi-ts -i ${openapiUrl} -o ./src/pdf-to-json`}
              />
              <CodeCard
                title="generate a Python client"
                language="bash"
                code={`openapi-generator-cli generate \\
  -i ${openapiUrl} \\
  -g python \\
  -o ./pdf-to-json-py`}
              />
            </div>
          </section>

          {/* Webhooks */}
          <section id="webhooks" className="scroll-mt-24">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03]">
                <Server className="h-5 w-5 text-cyan-400" />
              </div>
              <h2 className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-3xl font-bold tracking-[-0.02em] text-transparent">
                Webhooks
              </h2>
            </div>
            <p className="mb-5 max-w-2xl text-zinc-400">
              Subscribe to <code className="rounded bg-white/5 px-1.5 py-0.5 text-cyan-300">extraction.completed</code>{" "}
              to receive a signed POST as soon as an extraction is finished,
              including queued items that a reviewer just approved. Manage
              endpoints from the <Link href="/webhooks" className="text-cyan-300 hover:underline">Webhooks page</Link>.
            </p>
            <div className="mb-4 rounded-xl border border-white/10 bg-zinc-950/60 p-4 text-sm text-zinc-300">
              Each request includes an{" "}
              <code className="rounded bg-white/5 px-1.5 py-0.5 text-cyan-300">X-PdfJson-Signature</code>{" "}
              header in the form{" "}
              <code className="rounded bg-white/5 px-1.5 py-0.5 text-cyan-300">t=&lt;unix&gt;,v1=&lt;hex&gt;</code>.
              The signature is HMAC-SHA256 over{" "}
              <code className="rounded bg-white/5 px-1.5 py-0.5 text-cyan-300">{`${"`${t}.${rawBody}`"}`}</code>.
              Reject requests where the timestamp is more than 5 minutes off
              from your server clock.
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CodeCard
                title="verify in Node (Express)"
                language="javascript"
                code={`import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.PDF_TO_JSON_WEBHOOK_SECRET;

app.post(
  "/hooks/pdf-to-json",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const header = req.header("x-pdfjson-signature") ?? "";
    const parts = Object.fromEntries(
      header.split(",").map((p) => p.split("="))
    );
    const t = parts.t, v1 = parts.v1;
    if (!t || !v1) return res.status(400).end();
    if (Math.abs(Date.now() / 1000 - Number(t)) > 300) {
      return res.status(400).end(); // stale
    }
    const expected = crypto
      .createHmac("sha256", SECRET)
      .update(\`\${t}.\${req.body.toString("utf8")}\`)
      .digest("hex");
    if (!crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(v1)
    )) return res.status(401).end();

    const event = JSON.parse(req.body.toString("utf8"));
    // event.type === "extraction.completed"
    // event.data.extraction.{id,result,reviewStatus,...}
    res.status(200).end();
  }
);`}
              />
              <CodeCard
                title="verify in Python (Flask)"
                language="python"
                code={`import hmac, hashlib, os, time, json
from flask import Flask, request, abort

SECRET = os.environ["PDF_TO_JSON_WEBHOOK_SECRET"].encode()
app = Flask(__name__)

@app.post("/hooks/pdf-to-json")
def hook():
    header = request.headers.get("X-PdfJson-Signature", "")
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t, v1 = parts.get("t"), parts.get("v1")
    if not t or not v1:
        abort(400)
    if abs(time.time() - int(t)) > 300:
        abort(400)  # stale
    body = request.get_data()
    expected = hmac.new(
        SECRET, f"{t}.{body.decode()}".encode(), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, v1):
        abort(401)
    event = json.loads(body)
    # event["type"] == "extraction.completed"
    return ("", 204)`}
              />
            </div>
            <div className="mt-4 rounded-xl border border-white/10 bg-zinc-950/60 p-4 text-xs text-zinc-400">
              <strong className="text-zinc-200">Retries:</strong> a delivery that
              gets a non-2xx answer or no answer within 10 seconds is tried up to
              five more times, after 1 minute, 5 minutes, 30 minutes, 2 hours and
              12 hours. Answer with a{" "}
              <code className="rounded bg-white/5 px-1 py-0.5 text-cyan-300">2xx</code>{" "}
              straight away and do the slow work afterwards.
            </div>
          </section>

          {/* CTA */}
          <section className="pb-12">
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.05] via-white/[0.02] to-white/[0.05] p-10 text-center">
              <div className="pointer-events-none absolute -top-32 left-1/2 h-[300px] w-[600px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(34,211,238,0.20),transparent)] blur-3xl" />
              <h3 className="relative bg-gradient-to-b from-white to-white/70 bg-clip-text text-3xl font-bold tracking-[-0.02em] text-transparent">
                Try it with your own schema
              </h3>
              <p className="relative mx-auto mt-3 max-w-md text-zinc-400">
                Make a key, send a PDF with a schema, and get back JSON that passed the check.
              </p>
              <div className="relative mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href="/keys">
                  <button className="inline-flex h-12 items-center gap-2 rounded-xl bg-gradient-to-b from-cyan-400 to-cyan-500 px-6 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform hover:scale-[1.02]">
                    Create an API key
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </Link>
                <Link href="/playground">
                  <button className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-6 text-sm font-medium text-white transition-colors hover:border-white/30 hover:bg-white/[0.06]">
                    <Terminal className="h-4 w-4 text-zinc-400" />
                    Try the Playground
                  </button>
                </Link>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

export default Docs;
