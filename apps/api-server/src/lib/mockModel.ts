import type { SampleId } from "./samples";

// Stand-in for the language model when OPENAI_API_KEY is not set. It returns
// fixed answers for the three sample PDFs. Everything after the model call
// (schema check, retry, review routing, billing, audit trail) is the real code.

type MockReply = {
  body: Record<string, unknown>;
  inputTokens: number;
  outputTokens: number;
};

const invoice = {
  invoiceNumber: "INV-2026-0042",
  invoiceDate: "2026-03-02",
  dueDate: "2026-04-01",
  currency: "USD",
  subtotalAmount: 515,
  taxAmount: 41.2,
  totalAmount: 556.2,
  vendor: {
    name: "Lumen & Ledger Paper Co.",
    email: "billing@paper-co.example",
    phone: "+1 555 0100",
    address: "12 Sample Street, Springfield",
    taxId: "00-0000000",
  },
  customer: {
    name: "Harbor Example Studio",
    email: "accounts@harbor.example",
    address: "48 Demo Avenue, Riverton",
  },
  lineItems: [
    {
      description: "A4 copy paper, 80gsm, box of 5 reams",
      quantity: 10,
      unitPrice: 32.5,
      amount: 325,
      sku: "PAP-A4-80",
    },
    {
      description: "Recycled C5 envelopes, pack of 500",
      quantity: 4,
      unitPrice: 41.25,
      amount: 165,
      sku: "ENV-C5-500",
    },
    {
      description: "Same-day delivery",
      quantity: 1,
      unitPrice: 25,
      amount: 25,
      sku: null,
    },
  ],
  notes: "Payment due within 30 days.",
};

const statementTransactions = [
  { date: "2026-03-03", description: "Payroll deposit", amount: 3200 },
  { date: "2026-03-05", description: "Rent, 48 Demo Avenue", amount: -1450 },
  { date: "2026-03-14", description: "Grocery store", amount: -86.35 },
  { date: "2026-03-21", description: "Electric utility", amount: -112.9 },
  { date: "2026-03-28", description: "Transfer to savings", amount: -300 },
  { date: "2026-03-31", description: "Interest paid", amount: 2.65 },
];

const statement = {
  bankName: "First Example Bank",
  accountHolder: "Jordan Sample",
  accountNumberLast4: "0042",
  currency: "USD",
  statementPeriod: { start: "2026-03-01", end: "2026-03-31" },
  openingBalance: 2450,
  closingBalance: 3703.4,
  transactions: statementTransactions,
};

// First read of the statement: the kind of slips a model makes on printed
// figures. Three schema errors, all fixable once they are pointed out.
const statementFirstRead = {
  ...statement,
  statementPeriod: { start: "2026-03-01", end: "31/03/2026" },
  closingBalance: "3,703.40",
  transactions: statementTransactions.map((t, i) =>
    i === 2 ? { ...t, date: "14 Mar" } : t,
  ),
};

const trade = {
  tradeId: "TC-2026-000917",
  tradeDate: "2026-04-14",
  settlementDate: null,
  side: "BUY",
  security: { name: "Example Industries Inc. common stock", isin: "ZZ0000000017" },
  quantity: 1500,
  price: 42.17,
  grossAmount: 63255,
  commission: 12.5,
  netAmount: 63267.5,
  currency: "USD",
  counterparty: "Sample Clearing Desk",
};

// The document prints settlement as "T+1", so neither read can produce a
// date. The retry fixes the side and quantity but settlement stays null.
const tradeFirstRead = { ...trade, side: "Bought", quantity: "1,500" };

const replies: Record<SampleId, [MockReply, MockReply]> = {
  invoice: [
    { body: wrap("invoice", invoice), inputTokens: 1840, outputTokens: 420 },
    { body: wrap("invoice", invoice), inputTokens: 1840, outputTokens: 420 },
  ],
  "bank-statement": [
    { body: wrap("bank_statement", statementFirstRead), inputTokens: 2110, outputTokens: 515 },
    { body: wrap("bank_statement", statement), inputTokens: 2290, outputTokens: 505 },
  ],
  "trade-confirmation": [
    { body: wrap("trade_confirmation", tradeFirstRead), inputTokens: 1720, outputTokens: 310 },
    { body: wrap("trade_confirmation", trade), inputTokens: 1880, outputTokens: 305 },
  ],
};

function wrap(documentType: string, data: Record<string, unknown>): Record<string, unknown> {
  return { documentType, pages: 1, data: structuredClone(data) };
}

export function mockReply(sample: SampleId, attempt: 1 | 2): MockReply {
  const reply = replies[sample][attempt - 1];
  return { ...reply, body: structuredClone(reply.body) };
}

export function mockLatencyMs(): number {
  const raw = Number(process.env["MOCK_LATENCY_MS"] ?? "900");
  return Number.isFinite(raw) && raw >= 0 ? raw : 900;
}

// The values a careful reader would type in for the trade confirmation. Used
// by the tests and shown in the README walkthrough.
export const TRADE_SETTLEMENT_DATE = "2026-04-15";
