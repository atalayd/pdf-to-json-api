import Stripe from "stripe";

// Billing is optional. With no STRIPE_SECRET_KEY the API runs normally, the
// billing page says billing is off, and nothing here is ever called.
let client: Stripe | null = null;

export class BillingDisabledError extends Error {
  constructor() {
    super("Billing is not configured on this server (STRIPE_SECRET_KEY is not set)");
  }
}

export function billingEnabled(): boolean {
  return Boolean(process.env["STRIPE_SECRET_KEY"]);
}

export function getStripe(): Stripe {
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) throw new BillingDisabledError();
  client ??= new Stripe(key, {
    apiVersion: "2025-08-27.basil" as Stripe.LatestApiVersion,
  });
  return client;
}

const METER_EVENT_NAME =
  process.env["STRIPE_METER_EVENT_NAME"] ?? "pdf_to_json_extractions";

export async function reportExtractionMeterEvent(args: {
  stripeCustomerId: string | null;
  pages: number;
  costCents: number;
  extractionId: string;
}): Promise<void> {
  if (!args.stripeCustomerId || !billingEnabled()) return;
  try {
    await getStripe().billing.meterEvents.create({
      event_name: METER_EVENT_NAME,
      payload: {
        stripe_customer_id: args.stripeCustomerId,
        value: String(Math.max(1, args.pages)),
        cost_cents: String(args.costCents),
        extraction_id: args.extractionId,
      },
      identifier: args.extractionId,
    });
  } catch {
    // Meter may not be configured yet; never fail the extraction over telemetry.
  }
}
