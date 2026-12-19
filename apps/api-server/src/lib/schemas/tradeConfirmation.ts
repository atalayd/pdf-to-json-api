/**
 * JSON Schema for an equity trade confirmation.
 *
 * Settlement date is required as a real date. Confirmations often print a
 * convention such as "T+1" instead, which a model cannot turn into a date on
 * its own, so this is the kind of document that ends up with a reviewer.
 */
export const tradeConfirmationSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Trade confirmation",
  description:
    "Equity trade confirmation: trade and settlement dates, side, security, quantity, price and amounts.",
  type: "object",
  additionalProperties: false,
  required: [
    "tradeId",
    "tradeDate",
    "settlementDate",
    "side",
    "security",
    "quantity",
    "price",
    "grossAmount",
    "commission",
    "netAmount",
    "currency",
    "counterparty",
  ],
  properties: {
    tradeId: { type: "string" },
    tradeDate: { type: "string", format: "date" },
    settlementDate: { type: "string", format: "date" },
    side: { type: "string", enum: ["BUY", "SELL"] },
    security: {
      type: "object",
      additionalProperties: false,
      required: ["name", "isin"],
      properties: {
        name: { type: "string" },
        isin: {
          type: "string",
          pattern: "^[A-Z]{2}[A-Z0-9]{9}[0-9]$",
          description: "12-character ISIN.",
        },
      },
    },
    quantity: { type: "integer", minimum: 1 },
    price: { type: "number", exclusiveMinimum: 0 },
    grossAmount: { type: "number" },
    commission: { type: "number", minimum: 0 },
    netAmount: { type: "number" },
    currency: { type: "string", pattern: "^[A-Z]{3}$" },
    counterparty: { type: "string" },
  },
} as const;
