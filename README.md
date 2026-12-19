# PDF to JSON API

Send it a PDF and a JSON Schema and it returns JSON that has been checked against that schema. If the check fails, the model gets one more try with the exact errors sent back, and an answer that is still wrong waits in a review queue for a person to fix.

![Landing page demo. The first read of a bank statement breaks three schema rules and the retry fixes all three.](docs/demo.png)

## What you can do

- Run three sample PDFs in the playground and watch each step: read, check, retry, then a result or a hand-off to review.
- Call `POST /api/v1/extract` with an API key, a PDF and a schema (draft-07 or 2020-12).
- Fix failed extractions in the review queue. A correction is saved only if it passes the schema.
- Open any extraction and read its audit trail: both reads, the errors from each, who claimed it and what they changed.
- Create API keys with per-minute limits and monthly caps, and use signed webhooks, bulk uploads and saved schemas.

## Run it locally

You need Node 22 or newer and pnpm 10 (`corepack enable` installs pnpm).

```bash
pnpm install
pnpm start
```

Open http://localhost:3400. With no keys set, the app runs in demo mode: a mock model, an embedded database in `.data/`, one local demo user, and billing off. A badge at the top of the app says so.

The mock model only knows the three sample PDFs in `samples/`, and each one ends a different way:

| Sample | What happens |
|---|---|
| `invoice.pdf` | Passes the schema on the first read. |
| `bank-statement.pdf` | The first read returns the balance as text and two dates in the wrong format. The retry fixes all three. |
| `trade-confirmation.pdf` | Settlement is printed as "T+1", so both reads leave `settlementDate` empty. It goes to the review queue. |

In the app, open Playground and click each sample. Then open Review queue and claim the trade confirmation. Press Approve without changing anything and it is refused, because the JSON still breaks the schema. Set `"settlementDate": "2026-04-15"` and approve again. Then open Extractions and click the trade confirmation: its Pipeline tab replays each step, from the two failed reads to the reviewer's fix, beside the audit trail.

To call the API, create a key on the API keys page, then run this from the repo folder:

```bash
curl http://localhost:3400/api/v1/extract \
  -H "Authorization: Bearer sk_test_..." \
  -F "file=@samples/bank-statement.pdf" \
  -F "schema=<samples/bank-statement.schema.json"
```

The response has the extracted data, `"schemaValid": true` and `"retryCount": 1`, plus an `X-Schema-Validation: valid` header.

![Playground after the bank statement sample. Three fields fail on the first read and all three are fixed on the retry.](docs/playground.png)

## How it works

```mermaid
flowchart LR
  A[PDF and schema] --> B[Model reads the PDF]
  B --> C{Passes the schema?}
  C -- yes --> D[JSON returned]
  C -- no --> E[Retry with the errors]
  E --> F{Passes now?}
  F -- yes --> D
  F -- no --> G[Review queue]
  G --> H[Person fixes and approves]
  H --> D
```

Validation runs on Ajv with the 2020-12 dialect, and draft-07 schemas work too. A request without a schema skips the check. A plain field list such as `{"total": "number"}` is not checked either: the model gets it as a hint, and the response says `X-Schema-Validation: skipped`. Every step is written to an `extraction_events` table, and the audit trail and pipeline view both read from it.

A result that still fails the schema after the retry is free, up to a daily limit described under Good to know. Nothing is billed while an item waits for review. Over the API, a key that sends its failures to review pays a premium when a reviewer approves one: five times what the model run cost, unless you change the multiplier on the key. Playground runs never pay it.

![Review queue. Approve was refused because settlementDate is still null, and the audit trail on the left lists both reads.](docs/review-queue.png)

The code is a pnpm workspace:

- `apps/api-server` holds the Express 5 API, the extraction pipeline and the mock model.
- `apps/web` is the React 19 and Vite app: landing page, playground, review queue and dashboard.
- `lib/db` has the Drizzle schema and migrations. It runs on PGlite or Postgres.
- `lib/api-spec` has the OpenAPI spec. `lib/api-client-react` and `lib/api-zod` are generated from it.
- `samples` has the three made-up PDFs and their schemas.

## Connect real services (optional)

Copy `.env.example` to `.env` and fill in only the lines you need. A variable you leave empty keeps that part in demo mode.

| Variable | What it turns on |
|---|---|
| `OPENAI_API_KEY` | A real model that reads any PDF. `OPENAI_MODEL` defaults to `gpt-5-mini`, and `OPENAI_BASE_URL` points it at any OpenAI-compatible endpoint. |
| `DATABASE_URL` | Postgres in place of the embedded database. Migrations run at startup. |
| `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` | Sign-in with Clerk in place of the local demo user. |
| `STRIPE_SECRET_KEY` | Prepaid credit and checkout. Run `pnpm --filter @workspace/api-server run seed:stripe` once to create the credit packs. |
| `ADMIN_EMAILS`, `REVIEWER_EMAIL_ALLOWLIST` | Who can open the admin page and the review queue once sign-in is on. |

Restart `pnpm start` after you change `.env`. The web app reads `VITE_` variables when it is built, and `pnpm start` rebuilds it.

## Good to know

- `pnpm dev` runs the API on 3400 and Vite on 3401. The web app reloads as you edit. The API does not, so restart `pnpm dev` after changing server code.
- The API listens on 127.0.0.1, so only this machine can reach it. Set `HOST=0.0.0.0` in `.env` to open it to other computers or to run it inside a container.
- `pnpm test` runs 88 tests with no database and no keys. They cover the pipeline, the built-in schemas, a full review run against an in-memory database (premium billing included), the bulk upload runner, the webhook retry schedule and how each result is labelled.
- In demo mode each passing run takes about a cent from a made-up $50 balance, so the usage and billing pages have numbers to show. No card is ever charged.
- `pnpm run typecheck` and `pnpm run build` check and build every package.
- Over the API, sending failures to review is a setting on each key (API keys, then Edit limits), since an approved review is billed at a premium. It is off for a new key, so a failure goes straight back to the caller with `"schemaValid": false` and the errors. On the Extractions page its Pipeline tab ends on Returned. The playground always sends failures to review.
- Each API key gets 25 free schema failures a day (UTC). After that a failure is billed like a passing call, so a schema that can never pass does not turn into free extractions. Failures sent to the review queue are not billed at that point either way.
- Delete `.data/` to start again with an empty database.
- Keys start with `sk_test_` in demo mode and `sk_live_` once Clerk is on.

## Licence

MIT. See [LICENSE](LICENSE).
