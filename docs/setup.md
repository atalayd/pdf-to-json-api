# Setup and notes

## Connect real services (optional)

Copy `.env.example` to `.env` in the repo folder and fill in only the lines you need. A variable you leave empty keeps that part in demo mode.

| Variable | What it turns on |
|---|---|
| `OPENAI_API_KEY` | A real model that reads any PDF. `OPENAI_MODEL` defaults to `gpt-5-mini`, and `OPENAI_BASE_URL` points it at any OpenAI-compatible endpoint. |
| `DATABASE_URL` | Postgres in place of the embedded database. Migrations run at startup. |
| `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` | Sign-in with Clerk in place of the local demo user. |
| `STRIPE_SECRET_KEY` | Prepaid credit and checkout. Run `pnpm --filter @workspace/api-server run seed:stripe` once to create the credit packs. |
| `ADMIN_EMAILS`, `REVIEWER_EMAIL_ALLOWLIST` | Who can open the admin page and the review queue once sign-in is on. |

Restart `pnpm start` after you change `.env`. The web app reads `VITE_` variables when it is built, and `pnpm start` rebuilds it.

None of these has been tested against the real service.

## Billing rules

- A result that still fails the schema after the retry is free, up to the daily limit below.
- Each API key gets 25 free schema failures a day (UTC). After that a failure is billed like a passing call, so a schema that can never pass does not turn into free extractions. The header then reads `invalid_billed`.
- Nothing is billed while an item waits for review, even past the daily limit.
- A key that sends its failures to review pays a premium when a reviewer approves one: five times what the model run cost, unless you change the multiplier on the key. Playground runs never pay it.
- In demo mode each passing run takes about a cent from a made-up $50 balance, so the usage and billing pages have numbers to show. No card is ever charged.

## API keys and review

- Keys have per-minute limits and monthly caps.
- Keys start with `sk_test_` in demo mode and `sk_live_` once Clerk is on.
- Sending failures to review is a setting on each key (API keys, then Edit limits). It is off for a new key, so a failure goes straight back to the caller with `"schemaValid": false` and the errors. On the Extractions page its Pipeline tab ends on Returned. The playground always sends failures to review.

## Schemas

Validation runs on Ajv with the 2020-12 dialect, and draft-07 schemas work too. A plain field list such as `{"total": "number"}` is not checked: the model gets it as a hint, and the response says `X-Schema-Validation: skipped`.

## Running it

- `pnpm start` builds the app and serves it on http://localhost:3400.
- `pnpm dev` runs the API on 3400 and Vite on 3401. The web app reloads as you edit. The API does not, so restart `pnpm dev` after changing server code.
- The API listens on 127.0.0.1, so only this machine can reach it. Set `HOST=0.0.0.0` in `.env` to open it to other computers or to run it inside a container.
- Delete `.data/` to start again with an empty database.

## Tests

`pnpm test` runs 89 tests with no database and no keys. They cover the pipeline, the built-in schemas, a full review run against an in-memory database (premium billing included), the bulk upload runner, the webhook retry schedule and how each result is labelled. `pnpm run typecheck` and `pnpm run build` check and build every package.

## Layout

The code is a pnpm workspace.

- `apps/api-server` holds the Express 5 API, the extraction pipeline and the mock model.
- `apps/web` is the React 19 and Vite app: landing page, playground, review queue and dashboard.
- `lib/db` has the Drizzle schema and migrations. It runs on PGlite or Postgres.
- `lib/api-spec` has the OpenAPI spec. `lib/api-client-react` and `lib/api-zod` are generated from it.
- `samples` has the three made-up PDFs and their schemas.

## More screenshots

![Landing page demo. The first read of a bank statement breaks three schema rules and the retry fixes all three.](demo.png)

![Playground after the bank statement sample. The corrected values are marked on the sample page, next to the steps and the JSON.](playground.png)

![Review queue. Approve was refused because settlementDate is still null, and the audit trail on the left lists both reads.](review-queue.png)
