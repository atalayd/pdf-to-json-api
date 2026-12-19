// Writes the three made-up sample PDFs and their JSON Schemas to /samples.
// Run with: pnpm --filter @workspace/api-server run samples
//
// The PDFs are drawn by hand with the 14 standard PDF fonts, so this needs no
// PDF library. Every name, number and address in them is invented.

import { writeFileSync } from "node:fs";
import { SAMPLES, type SampleId } from "../src/lib/samples";
import { getSchema } from "../src/lib/schemas";
import { fromRoot } from "../src/lib/runtime";

type Rgb = [number, number, number];

const INK: Rgb = [0.12, 0.14, 0.18];
const MUTED: Rgb = [0.42, 0.45, 0.5];
const ACCENT: Rgb = [0.05, 0.45, 0.55];
const BAND: Rgb = [0.93, 0.96, 0.97];
const RULE = 0.82;

// Helvetica advance widths (per 1000 em) for the characters used in amounts.
const WIDTHS: Record<string, number> = {
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556,
  "7": 556, "8": 556, "9": 556, ".": 278, ",": 278, "-": 333, " ": 278,
  "+": 584, U: 722, S: 667, D: 722, "%": 889,
};

function textWidth(s: string, size: number): number {
  return [...s].reduce((w, ch) => w + (WIDTHS[ch] ?? 556), 0) * (size / 1000);
}

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

class Page {
  private ops: string[] = [];

  text(x: number, y: number, s: string, opts: { size?: number; bold?: boolean; color?: Rgb } = {}): this {
    const size = opts.size ?? 10;
    const [r, g, b] = opts.color ?? INK;
    this.ops.push(`BT /${opts.bold ? "F2" : "F1"} ${size} Tf ${r} ${g} ${b} rg ${x.toFixed(2)} ${y} Td (${esc(s)}) Tj ET`);
    return this;
  }

  right(xRight: number, y: number, s: string, opts: { size?: number; bold?: boolean; color?: Rgb } = {}): this {
    return this.text(xRight - textWidth(s, opts.size ?? 10), y, s, opts);
  }

  rect(x: number, y: number, w: number, h: number, [r, g, b]: Rgb): this {
    this.ops.push(`${r} ${g} ${b} rg ${x} ${y} ${w} ${h} re f`);
    return this;
  }

  rule(x1: number, y: number, x2: number, gray = RULE): this {
    this.ops.push(`${gray} G 0.6 w ${x1} ${y} m ${x2} ${y} l S`);
    return this;
  }

  stream(): string {
    return this.ops.join("\n");
  }
}

function header(page: Page, issuer: string, docTitle: string): void {
  page.rect(0, 742, 612, 50, BAND);
  page.text(48, 762, issuer, { size: 15, bold: true, color: ACCENT });
  page.right(564, 762, docTitle.toUpperCase(), { size: 13, bold: true });
  page.text(48, 722, "SAMPLE DOCUMENT. Every name, number and address on this page is made up.", {
    size: 8,
    color: MUTED,
  });
}

function buildPdf(sample: SampleId, title: string, page: Page): Buffer {
  const content = page.stream();
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    `<< /Title (${esc(title)}) /Creator (pdf-to-json-api sample generator) /Keywords (pdf-to-json-sample:${sample}) >>`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

function invoicePage(): Page {
  const p = new Page();
  header(p, "Lumen & Ledger Paper Co.", "Invoice");
  p.text(48, 690, "Lumen & Ledger Paper Co.", { bold: true });
  p.text(48, 676, "12 Sample Street, Springfield");
  p.text(48, 662, "billing@paper-co.example  |  +1 555 0100");
  p.text(48, 648, "Tax ID 00-0000000", { color: MUTED });

  p.text(360, 690, "Invoice no.", { color: MUTED }).right(564, 690, "INV-2026-0042", { bold: true });
  p.text(360, 676, "Issued", { color: MUTED }).right(564, 676, "2026-03-02");
  p.text(360, 662, "Due", { color: MUTED }).right(564, 662, "2026-04-01");
  p.text(360, 648, "Currency", { color: MUTED }).right(564, 648, "USD");

  p.text(48, 612, "BILL TO", { size: 8, bold: true, color: MUTED });
  p.text(48, 598, "Harbor Example Studio", { bold: true });
  p.text(48, 584, "48 Demo Avenue, Riverton");
  p.text(48, 570, "accounts@harbor.example");

  const top = 530;
  p.rect(48, top - 6, 516, 22, BAND);
  p.text(56, top, "Description", { size: 9, bold: true });
  p.text(300, top, "SKU", { size: 9, bold: true });
  p.right(400, top, "Qty", { size: 9, bold: true });
  p.right(480, top, "Unit price", { size: 9, bold: true });
  p.right(556, top, "Amount", { size: 9, bold: true });
  const rows: [string, string, string, string, string][] = [
    ["A4 copy paper, 80gsm, box of 5 reams", "PAP-A4-80", "10", "32.50", "325.00"],
    ["Recycled C5 envelopes, pack of 500", "ENV-C5-500", "4", "41.25", "165.00"],
    ["Same-day delivery", "", "1", "25.00", "25.00"],
  ];
  rows.forEach(([d, sku, q, u, a], i) => {
    const y = top - 28 - i * 22;
    p.text(56, y, d).text(300, y, sku, { color: MUTED }).right(400, y, q).right(480, y, u).right(556, y, a);
    p.rule(48, y - 8, 564);
  });

  const ty = top - 28 - rows.length * 22 - 16;
  p.text(380, ty, "Subtotal", { color: MUTED }).right(556, ty, "515.00");
  p.text(380, ty - 16, "Tax (8%)", { color: MUTED }).right(556, ty - 16, "41.20");
  p.rule(380, ty - 26, 564, 0.6);
  p.text(380, ty - 42, "Total due (USD)", { bold: true }).right(556, ty - 42, "556.20", { bold: true, size: 12 });

  p.text(48, 120, "Payment due within 30 days.", { color: MUTED });
  return p;
}

function statementPage(): Page {
  const p = new Page();
  header(p, "First Example Bank", "Account statement");
  p.text(48, 690, "Account holder", { color: MUTED }).text(160, 690, "Jordan Sample", { bold: true });
  p.text(48, 674, "Account", { color: MUTED }).text(160, 674, "Checking, ending 0042");
  p.text(48, 658, "Statement period", { color: MUTED }).text(160, 658, "01/03/2026 to 31/03/2026");
  p.text(48, 642, "Currency", { color: MUTED }).text(160, 642, "USD");

  p.rect(360, 640, 204, 62, BAND);
  p.text(372, 684, "Opening balance", { size: 9, color: MUTED }).right(552, 684, "2,450.00");
  p.text(372, 666, "Closing balance", { size: 9, color: MUTED }).right(552, 666, "3,703.40", { bold: true });
  p.text(372, 648, "Page 1 of 1", { size: 8, color: MUTED });

  const top = 600;
  p.rect(48, top - 6, 516, 22, BAND);
  p.text(56, top, "Date", { size: 9, bold: true });
  p.text(130, top, "Description", { size: 9, bold: true });
  p.right(470, top, "Amount", { size: 9, bold: true });
  p.right(556, top, "Balance", { size: 9, bold: true });
  const rows: [string, string, string, string][] = [
    ["03 Mar", "Payroll deposit", "+3,200.00", "5,650.00"],
    ["05 Mar", "Rent, 48 Demo Avenue", "-1,450.00", "4,200.00"],
    ["14 Mar", "Grocery store", "-86.35", "4,113.65"],
    ["21 Mar", "Electric utility", "-112.90", "4,000.75"],
    ["28 Mar", "Transfer to savings", "-300.00", "3,700.75"],
    ["31 Mar", "Interest paid", "+2.65", "3,703.40"],
  ];
  rows.forEach(([d, desc, amt, bal], i) => {
    const y = top - 28 - i * 22;
    p.text(56, y, d).text(130, y, desc).right(470, y, amt).right(556, y, bal, { color: MUTED });
    p.rule(48, y - 8, 564);
  });
  p.text(48, 120, "Questions about this statement? This bank does not exist, so there is no one to call.", {
    size: 8,
    color: MUTED,
  });
  return p;
}

function tradePage(): Page {
  const p = new Page();
  header(p, "Example Brokerage", "Trade confirmation");
  p.text(48, 690, "We confirm the following trade for account SAMPLE-ACCT-01.", { color: MUTED });

  const fields: [string, string, boolean?][] = [
    ["Trade ID", "TC-2026-000917", true],
    ["Trade date", "2026-04-14"],
    ["Settlement", "T+1 (regular way)"],
    ["You", "Bought", true],
    ["Security", "Example Industries Inc. common stock"],
    ["ISIN", "ZZ0000000017"],
    ["Quantity", "1,500"],
    ["Price", "USD 42.1700"],
    ["Counterparty", "Sample Clearing Desk"],
  ];
  fields.forEach(([k, v, bold], i) => {
    const y = 654 - i * 22;
    p.text(48, y, k, { color: MUTED }).text(140, y, v, { bold: bold ?? false });
    p.rule(48, y - 8, 352);
  });

  p.rect(372, 520, 192, 134, BAND);
  p.text(384, 636, "AMOUNTS (USD)", { size: 8, bold: true, color: MUTED });
  p.text(384, 614, "Gross amount", { size: 9, color: MUTED }).right(552, 614, "63,255.00");
  p.text(384, 594, "Commission", { size: 9, color: MUTED }).right(552, 594, "12.50");
  p.rule(384, 582, 552, 0.6);
  p.text(384, 564, "Net amount", { size: 9, bold: true }).right(552, 564, "63,267.50", { bold: true });
  p.text(384, 532, "Debited from your account", { size: 8, color: MUTED });

  p.text(48, 420, "Settlement follows the market convention shown above.", { size: 9, color: MUTED });
  p.text(48, 120, "This confirmation is a made-up sample for software testing. No trade took place.", {
    size: 8,
    color: MUTED,
  });
  return p;
}

const pages: Record<SampleId, () => Page> = {
  invoice: invoicePage,
  "bank-statement": statementPage,
  "trade-confirmation": tradePage,
};

for (const sample of SAMPLES) {
  const pdf = buildPdf(sample.id, `${sample.title} (sample)`, pages[sample.id]());
  writeFileSync(fromRoot("samples", sample.filename), pdf);
  const schema = getSchema(sample.schemaName);
  if (!schema) throw new Error(`No schema named ${sample.schemaName}`);
  writeFileSync(
    fromRoot("samples", `${sample.id}.schema.json`),
    JSON.stringify(schema.schema, null, 2) + "\n",
  );
  console.log(`wrote samples/${sample.filename} and samples/${sample.id}.schema.json`);
}
