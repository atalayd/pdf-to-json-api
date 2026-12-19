// Creates the three credit packs in your Stripe account (test mode is fine).
// Run once after setting STRIPE_SECRET_KEY in .env:  pnpm --filter @workspace/api-server run seed:stripe
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Set STRIPE_SECRET_KEY first.");
  process.exit(1);
}
const stripe = new Stripe(key);

const packs = [
  { name: "Starter pack", desc: "1,000 credits", amountCents: 1000, creditCents: 1000 },
  { name: "Builder pack", desc: "5,500 credits", amountCents: 5000, creditCents: 5500 },
  { name: "Production pack", desc: "12,000 credits", amountCents: 10000, creditCents: 12000 },
];

const existing = await stripe.products.list({ limit: 100, active: true });
for (const p of packs) {
  const metadata = { credits_cents: String(p.creditCents), pack: "pdf-to-json-api" };
  let prod = existing.data.find((x) => x.name === p.name);
  prod = prod
    ? await stripe.products.update(prod.id, { description: p.desc, metadata })
    : await stripe.products.create({ name: p.name, description: p.desc, metadata });
  const prices = await stripe.prices.list({ product: prod.id, active: true, limit: 10 });
  let price = prices.data.find((pr) => pr.unit_amount === p.amountCents && pr.currency === "usd");
  price ??= await stripe.prices.create({ product: prod.id, unit_amount: p.amountCents, currency: "usd" });
  console.log(`${p.name}: ${prod.id} / ${price.id}`);
}
