import { invoiceSchema } from "./invoice";
import { leaseSchema } from "./lease";
import { receiptSchema } from "./receipt";
import { bankStatementSchema } from "./bankStatement";
import { tradeConfirmationSchema } from "./tradeConfirmation";

export interface SchemaEntry {
  name: string;
  title: string;
  description: string;
  schema: Record<string, unknown>;
}

/**
 * The pre-built schemas that ship with the API. Keys are stable identifiers
 * used in `GET /api/schemas/:name`. The invoice schema is also the only one
 * the public landing-page demo accepts (see routes/demoExtract).
 *
 * Adding a new schema: drop a `<name>.ts` file beside this index, register it
 * here, and add a sample fixture to `test/schemas.test.ts`.
 */
export const SCHEMA_LIBRARY: Record<string, SchemaEntry> = {
  invoice: {
    name: "invoice",
    title: invoiceSchema.title,
    description: invoiceSchema.description,
    schema: invoiceSchema as unknown as Record<string, unknown>,
  },
  lease: {
    name: "lease",
    title: leaseSchema.title,
    description: leaseSchema.description,
    schema: leaseSchema as unknown as Record<string, unknown>,
  },
  receipt: {
    name: "receipt",
    title: receiptSchema.title,
    description: receiptSchema.description,
    schema: receiptSchema as unknown as Record<string, unknown>,
  },
  "bank-statement": {
    name: "bank-statement",
    title: bankStatementSchema.title,
    description: bankStatementSchema.description,
    schema: bankStatementSchema as unknown as Record<string, unknown>,
  },
  "trade-confirmation": {
    name: "trade-confirmation",
    title: tradeConfirmationSchema.title,
    description: tradeConfirmationSchema.description,
    schema: tradeConfirmationSchema as unknown as Record<string, unknown>,
  },
};

export type SchemaName = keyof typeof SCHEMA_LIBRARY;

export function getSchema(name: string): SchemaEntry | null {
  return Object.prototype.hasOwnProperty.call(SCHEMA_LIBRARY, name)
    ? SCHEMA_LIBRARY[name as SchemaName]
    : null;
}

export function listSchemas(): Array<Omit<SchemaEntry, "schema">> {
  return Object.values(SCHEMA_LIBRARY).map(({ schema: _schema, ...rest }) => rest);
}
