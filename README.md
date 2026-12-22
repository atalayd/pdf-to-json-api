# PDF to JSON API

Send it a PDF and a JSON Schema and it checks the model's answer against your rules. When the answer breaks them, the model gets the exact errors back for one more try, and if it is still wrong after that, it can go to a person to fix.

![A sample bank statement under its pipeline steps: three fields are marked wrong on the page, the errors go back to the model, and the marks turn green with the corrected values](docs/catch-and-fix.gif)

**[Open the playground in your browser](https://www.atalaydurdu.com/live/pdf-to-json-api#/playground)**. There is nothing to install, the documents are made up and a reload starts over.

## Things to try

Each of these takes under a minute.

1. Click **Bank statement page** and keep an eye on the page under **Document** while it runs. The three fields the model got wrong are marked on it with what it returned, then corrected.
2. Click **Trade confirmation**, then open **Review Queue**, press **Claim** on the newest item and press **Approve** without changing anything.
3. Type `"tomorrow"` as the `settlementDate` and approve again. Then use `2026-04-15`, the business day after the trade.

## How it works

```mermaid
%%{init: {"flowchart": {"rankSpacing": 26, "nodeSpacing": 22}}}%%
flowchart LR
  A["PDF and<br/>schema"] --> B["Model<br/>reads it"]
  B --> C["Schema<br/>check"]
  C -- passes --> D["JSON"]
  C -- fails --> E["Retry with<br/>the errors"]
  E --> F["Second<br/>check"]
  F -- passes --> D
  F -- fails --> G["Person<br/>fixes it"]
  G --> D
  D ~~~ gap["&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;"]
  style gap fill:none,stroke:none
```

The check is done by code (Ajv, with draft-07 and 2020-12 schemas), so the model is never asked to grade its own work. The playground always sends a second failure to the review queue. Over the API that is a setting on each key.

The design decision I would defend is that an answer which still breaks the schema is never passed off as a good one. The API does return it, with a 200, so the caller keeps the data, but the response says `"schemaValid": false`, lists each error and carries an `X-Schema-Validation` header of `invalid`. With review turned on the header reads `queued_for_review`, and the result webhook waits for a reviewer to approve. A correction from a reviewer goes through the same check before it is saved.

Every step is written to an audit trail that shows both reads, their errors, who claimed the item and what they changed. The app also has API keys with rate limits and monthly caps, signed webhooks, bulk upload and saved schemas.

## Run it yourself

You need Node 22 or newer and pnpm 10 (`corepack enable` installs pnpm).

```bash
git clone https://github.com/atalayd/pdf-to-json-api.git
cd pdf-to-json-api
pnpm install
pnpm start
```

Open http://localhost:3400. With no keys set it runs in demo mode: a mock model, an embedded database in `.data/`, one local demo user and billing off. The mock model has prepared answers for the three PDFs in `samples/` and cannot read any other file. The schema check, the retry, the review queue and the audit trail are the real code.

To call the API, create a key on the API keys page and run this from the repo folder:

```bash
curl http://localhost:3400/api/v1/extract \
  -H "Authorization: Bearer sk_test_..." \
  -F "file=@samples/bank-statement.pdf" \
  -F "schema=<samples/bank-statement.schema.json"
```

The response has the extracted data, `"schemaValid": true` and `"retryCount": 1`.

## Good to know

- The check proves the shape of the data and cannot tell whether a value is true. A wrong amount that is still a number passes.
- I have not tested a real OpenAI model, Postgres, Clerk, Stripe, webhook delivery to a receiver or the rate limit responses.
- There is one retry.
- A request with no schema is not checked. Neither is a plain field list, a schema that does not compile, one over 64 KB or one nested more than 12 levels deep. The response then says `X-Schema-Validation: skipped`, so look for it.
- Without Clerk there is no sign-in. The API only listens on 127.0.0.1 unless you change `HOST`.

Real services, environment variables, billing rules and the remaining notes are in [docs/setup.md](docs/setup.md).

## Licence

MIT. See [LICENSE](LICENSE).
