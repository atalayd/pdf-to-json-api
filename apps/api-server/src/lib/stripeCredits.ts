import type Stripe from "stripe";

/**
 * Single source of truth for "how many credits does buying this Stripe item
 * grant the user?". Setup docs recommend `credits_cents` on the *price*; the
 * original code read `credit_cents` from the *product*. To never under-credit
 * a customer because of a key/location mismatch, we accept both names, on
 * both the price and the product, and always prefer the most specific.
 *
 * Lookup order (first non-zero positive integer wins):
 *   1. price.metadata.credits_cents
 *   2. price.metadata.credit_cents
 *   3. product.metadata.credits_cents
 *   4. product.metadata.credit_cents
 *
 * Returns null when nothing valid is found, letting callers decide on a
 * fallback (typically the unit_amount).
 */
export function readCreditCents(
  priceMeta: Record<string, unknown> | null | undefined,
  productMeta: Record<string, unknown> | null | undefined,
): number | null {
  const sources: Array<Record<string, unknown> | null | undefined> = [
    priceMeta,
    productMeta,
  ];
  const keys = ["credits_cents", "credit_cents"];
  for (const meta of sources) {
    if (!meta) continue;
    for (const k of keys) {
      const raw = meta[k];
      const n =
        typeof raw === "number"
          ? raw
          : typeof raw === "string"
            ? parseInt(raw, 10)
            : NaN;
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

/**
 * Convenience for callers that already have a Stripe Price (with optional
 * expanded product). Returns the credit amount, falling back to unit_amount
 * if no metadata is configured.
 */
export function creditCentsForPrice(
  price: Stripe.Price | null | undefined,
): number | null {
  if (!price) return null;
  const productMeta =
    price.product && typeof price.product === "object" && "metadata" in price.product
      ? (price.product.metadata as Record<string, unknown> | null | undefined)
      : null;
  const fromMeta = readCreditCents(price.metadata, productMeta);
  if (fromMeta !== null) return fromMeta;
  return typeof price.unit_amount === "number" && price.unit_amount > 0
    ? price.unit_amount
    : null;
}
