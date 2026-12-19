import { fromRoot } from "./runtime";

export type SampleId = "invoice" | "bank-statement" | "trade-confirmation";

export type SampleOutcome = "valid" | "retried" | "review";

export type SampleInfo = {
  id: SampleId;
  title: string;
  filename: string;
  documentType: string;
  schemaName: string;
  expected: SampleOutcome;
  summary: string;
};

// Three made-up documents that ship in /samples. Without an OpenAI key the
// mock model answers for these files only, and each one takes a different
// path through the pipeline.
export const SAMPLES: readonly SampleInfo[] = [
  {
    id: "invoice",
    title: "Supplier invoice",
    filename: "invoice.pdf",
    documentType: "invoice",
    schemaName: "invoice",
    expected: "valid",
    summary: "Clean document. Passes the schema check on the first read.",
  },
  {
    id: "bank-statement",
    title: "Bank statement page",
    filename: "bank-statement.pdf",
    documentType: "bank_statement",
    schemaName: "bank-statement",
    expected: "retried",
    summary:
      "First read has a text balance and two non-ISO dates. The retry sends those errors back and the second read passes.",
  },
  {
    id: "trade-confirmation",
    title: "Trade confirmation",
    filename: "trade-confirmation.pdf",
    documentType: "trade_confirmation",
    schemaName: "trade-confirmation",
    expected: "review",
    summary:
      "Settlement is printed as T+1, not a date. Both reads fail, so it goes to the review queue for a person to fix.",
  },
];

const MARKER = /pdf-to-json-sample:([a-z-]+)/;

export function getSample(id: string): SampleInfo | null {
  return SAMPLES.find((s) => s.id === id) ?? null;
}

// Each sample PDF carries a marker in its document info. Matching on the
// marker (not the filename) means a renamed copy is still recognised.
export function detectSample(fileBase64: string): SampleInfo | null {
  const raw = fileBase64.replace(/^data:[^,]*,/, "");
  const text = Buffer.from(raw, "base64").toString("latin1");
  const match = MARKER.exec(text);
  return match ? getSample(match[1]!) : null;
}

export function isPdfBytes(fileBase64: string): boolean {
  const raw = fileBase64.replace(/^data:[^,]*,/, "");
  return Buffer.from(raw.slice(0, 12), "base64").toString("latin1").startsWith("%PDF-");
}

export function samplePath(sample: SampleInfo): string {
  return fromRoot("samples", sample.filename);
}
