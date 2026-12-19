/**
 * JSON Schema for one page of a bank account statement.
 *
 * Dates must be ISO-8601 and money must be numbers, which is exactly where a
 * model reading a printed statement tends to slip ("31/03/2026", "4,218.40").
 */
export const bankStatementSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Bank statement",
  description:
    "One statement page: account, period, opening and closing balance, and each transaction.",
  type: "object",
  additionalProperties: false,
  required: [
    "bankName",
    "accountHolder",
    "accountNumberLast4",
    "currency",
    "statementPeriod",
    "openingBalance",
    "closingBalance",
    "transactions",
  ],
  properties: {
    bankName: { type: "string" },
    accountHolder: { type: "string" },
    accountNumberLast4: {
      type: "string",
      pattern: "^[0-9]{4}$",
      description: "Last four digits of the account number.",
    },
    currency: { type: "string", pattern: "^[A-Z]{3}$" },
    statementPeriod: {
      type: "object",
      additionalProperties: false,
      required: ["start", "end"],
      properties: {
        start: { type: "string", format: "date" },
        end: { type: "string", format: "date" },
      },
    },
    openingBalance: { type: "number" },
    closingBalance: { type: "number" },
    transactions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "description", "amount"],
        properties: {
          date: { type: "string", format: "date" },
          description: { type: "string" },
          amount: {
            type: "number",
            description: "Positive for money in, negative for money out.",
          },
        },
      },
    },
  },
} as const;
