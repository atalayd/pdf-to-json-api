/**
 * Pre-built JSON Schema for receipt extraction.
 *
 * Smaller than invoice — receipts skip the formal vendor/customer split and
 * usually have payment-method and tip data instead.
 */
export const receiptSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Receipt",
  description: "Retail / hospitality receipt extraction schema.",
  type: "object",
  additionalProperties: false,
  required: ["totalAmount", "currency"],
  properties: {
    merchantName: { type: ["string", "null"] },
    merchantAddress: { type: ["string", "null"] },
    transactionDate: {
      type: ["string", "null"],
      description: "Date and time of the transaction (ISO-8601).",
      format: "date-time",
    },
    currency: {
      type: "string",
      pattern: "^[A-Z]{3}$",
      description: "ISO-4217 currency code (e.g. USD).",
    },
    subtotalAmount: { type: ["number", "null"] },
    taxAmount: { type: ["number", "null"] },
    tipAmount: { type: ["number", "null"] },
    totalAmount: { type: "number" },
    paymentMethod: {
      type: ["string", "null"],
      enum: [
        "cash",
        "credit_card",
        "debit_card",
        "mobile_wallet",
        "gift_card",
        "other",
        null,
      ],
    },
    cardLastFour: {
      type: ["string", "null"],
      pattern: "^[0-9]{4}$",
    },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["description", "amount"],
        properties: {
          description: { type: "string" },
          quantity: { type: ["number", "null"] },
          amount: { type: "number" },
        },
      },
    },
  },
} as const;
