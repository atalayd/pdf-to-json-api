/**
 * Pre-built JSON Schema for invoice extraction.
 *
 * Hand-tuned against draft 2020-12. Designed to be the canonical schema for
 * the public landing-page demo and the most common AP/AR integration target.
 * Required fields are intentionally minimal so honest-but-incomplete invoices
 * still validate; rich detail lives in optional fields.
 */
export const invoiceSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Invoice",
  description:
    "Invoice: vendor, customer, line items, totals and dates.",
  type: "object",
  additionalProperties: false,
  required: ["invoiceNumber", "totalAmount", "currency"],
  properties: {
    invoiceNumber: {
      type: "string",
      description: "Vendor-assigned invoice / document number.",
    },
    invoiceDate: {
      type: ["string", "null"],
      description: "Invoice issue date in ISO-8601 (YYYY-MM-DD).",
      format: "date",
    },
    dueDate: {
      type: ["string", "null"],
      format: "date",
    },
    currency: {
      type: "string",
      description: "ISO-4217 currency code (e.g. USD, EUR, GBP).",
      pattern: "^[A-Z]{3}$",
    },
    subtotalAmount: { type: ["number", "null"] },
    taxAmount: { type: ["number", "null"] },
    totalAmount: {
      type: "number",
      description: "Total amount payable, after tax and discounts.",
    },
    vendor: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        name: { type: "string" },
        email: { type: ["string", "null"], format: "email" },
        phone: { type: ["string", "null"] },
        address: { type: ["string", "null"] },
        taxId: {
          type: ["string", "null"],
          description: "VAT, EIN or GSTIN, whichever the vendor uses.",
        },
      },
      required: ["name"],
    },
    customer: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        name: { type: ["string", "null"] },
        email: { type: ["string", "null"], format: "email" },
        address: { type: ["string", "null"] },
      },
    },
    lineItems: {
      type: "array",
      description: "Each billable row on the invoice.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["description", "amount"],
        properties: {
          description: { type: "string" },
          quantity: { type: ["number", "null"] },
          unitPrice: { type: ["number", "null"] },
          amount: {
            type: "number",
            description: "Line subtotal (quantity * unitPrice, before tax).",
          },
          sku: { type: ["string", "null"] },
        },
      },
    },
    notes: { type: ["string", "null"] },
  },
} as const;
