// End to end through the HTTP routes with an in-memory database and the mock
// model: extract each sample, send the failed one through the review queue,
// and check the audit trail. Needs no DATABASE_URL and no API keys.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { initDb, shutdownDb } from "@workspace/db";
import { SAMPLES, samplePath } from "../src/lib/samples";
import { getSchema } from "../src/lib/schemas";
import { fromRoot } from "../src/lib/runtime";

let server: Server;
let base = "";

type Json = Record<string, unknown>;

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Json };
}

function samplePayload(id: string) {
  const sample = SAMPLES.find((s) => s.id === id);
  assert.ok(sample);
  return {
    filename: sample.filename,
    fileBase64: readFileSync(samplePath(sample)).toString("base64"),
    schemaJson: getSchema(sample.schemaName)?.schema,
  };
}

before(async () => {
  for (const key of ["OPENAI_API_KEY", "CLERK_SECRET_KEY", "STRIPE_SECRET_KEY", "DATABASE_URL"]) {
    delete process.env[key];
  }
  process.env["MOCK_LATENCY_MS"] = "0";
  process.env["LOG_LEVEL"] = "silent";
  await initDb({ migrationsFolder: fromRoot("lib", "db", "migrations"), embeddedDir: "memory://" });
  const { default: app } = await import("../src/app");
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await shutdownDb();
});

describe("demo mode end to end", () => {
  it("reports demo, mock model, billing off and the embedded database", async () => {
    const { body } = await call("GET", "/config");
    assert.deepEqual(body, { auth: "demo", model: "mock", billing: false, database: "embedded" });
  });

  it("serves the sample PDFs", async () => {
    const res = await fetch(`${base}/samples/invoice/pdf`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    assert.equal((await fetch(`${base}/samples/nope/pdf`)).status, 404);
  });

  it("routes the trade confirmation to review and lets a reviewer fix it", async () => {
    const invoice = await call("POST", "/playground/extract", samplePayload("invoice"));
    assert.equal(invoice.body["schemaValid"], true);
    assert.equal(invoice.body["reviewStatus"], null);

    const trade = await call("POST", "/playground/extract", samplePayload("trade-confirmation"));
    assert.equal(trade.body["schemaValid"], false);
    assert.equal(trade.body["reviewStatus"], "pending");
    assert.equal(trade.body["costCents"], 0);
    const id = trade.body["id"] as string;

    const queue = await call("GET", "/reviews/queue");
    const queued = queue.body as unknown as Json[];
    assert.deepEqual(queued.map((q) => q["id"]), [id]);

    const claimed = await call("POST", `/reviews/${id}/claim`);
    assert.equal(claimed.body["reviewStatus"], "in_progress");
    assert.equal(claimed.body["reviewClaimedByEmail"], "demo@example.com");
    // Read back in the order the model wrote the fields, which jsonb would sort.
    assert.deepEqual(
      Object.keys(claimed.body["resultJson"] as Json).slice(0, 4),
      ["tradeId", "tradeDate", "settlementDate", "side"],
    );
    const claimedQueue = (await call("GET", "/reviews/queue")).body as unknown as Json[];
    assert.equal(claimedQueue[0]?.["reviewClaimedByEmail"], "demo@example.com");

    const modelOutput = claimed.body["resultJson"] as Json;
    const unchanged = await call("POST", `/reviews/${id}/submit`, {
      action: "approve",
      correctedData: modelOutput,
    });
    assert.equal(unchanged.status, 422);
    assert.deepEqual(unchanged.body["validationErrors"], ["/settlementDate must be string"]);

    const fixed = await call("POST", `/reviews/${id}/submit`, {
      action: "approve",
      correctedData: { ...modelOutput, settlementDate: "2026-04-15" },
      note: "T+1 from the trade date",
    });
    assert.equal(fixed.status, 200);
    assert.equal(fixed.body["reviewStatus"], "approved");

    const detail = await call("GET", `/extractions/${id}`);
    const events = detail.body["events"] as Json[];
    assert.deepEqual(
      events.map((e) => e["step"]),
      ["received", "attempt", "attempt", "routed_to_review", "review_claimed", "review_approved"],
    );
    const approved = events.at(-1)?.["detail"] as Json;
    assert.deepEqual(approved["changedFields"], ["/settlementDate"]);
    assert.equal(detail.body["schemaValid"], false, "the model's own result stays on record");
    assert.deepEqual((detail.body["correctedData"] as Json)["settlementDate"], "2026-04-15");
  });

  it("charges an API key the review premium on approval", async () => {
    const created = await call("POST", "/keys", { name: "review routing" });
    const secret = created.body["secret"] as string;
    const keyId = (created.body["key"] as Json)["id"] as string;
    const patched = await call("PATCH", `/keys/${keyId}`, { reviewRoutingEnabled: true });
    assert.equal(patched.body["reviewPremiumMultiplier"], 5);

    const form = new FormData();
    form.append("file", new Blob([readFileSync(fromRoot("samples", "trade-confirmation.pdf"))], { type: "application/pdf" }), "trade-confirmation.pdf");
    form.append("schema", readFileSync(fromRoot("samples", "trade-confirmation.schema.json"), "utf8"));
    const res = await fetch(`${base}/v1/extract`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: form,
    });
    const queued = (await res.json()) as Json;
    assert.equal(queued["reviewStatus"], "pending");
    assert.equal(queued["costCents"], 0, "nothing is billed while the item waits for a reviewer");
    const id = queued["id"] as string;

    const before = (await call("GET", "/me")).body["creditCents"] as number;
    const claimed = await call("POST", `/reviews/${id}/claim`);
    const approved = await call("POST", `/reviews/${id}/submit`, {
      action: "approve",
      correctedData: { ...(claimed.body["resultJson"] as Json), settlementDate: "2026-04-15" },
    });
    assert.equal(approved.status, 200);
    // The mock model's trade confirmation costs 1 cent, so 5x is 5 cents.
    assert.equal(approved.body["reviewPremiumCents"], 5);
    assert.equal(approved.body["costCents"], 5);
    const after = (await call("GET", "/me")).body["creditCents"] as number;
    assert.equal(before - after, 5);
    assert.equal((await call("DELETE", `/keys/${keyId}`)).status, 204);
  });

  it("refuses a second saved schema with the same name", async () => {
    const body = { name: "Totals", schemaJson: { type: "object", properties: { total: { type: "number" } } } };
    assert.equal((await call("POST", "/schemas/saved", body)).status, 201);
    const again = await call("POST", "/schemas/saved", body);
    assert.equal(again.status, 409);
    assert.equal(again.body["error"], "A schema with that name already exists");
  });

  it("answers a malformed request body with JSON", async () => {
    const res = await fetch(`${base}/schemas/saved`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ not json",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof ((await res.json()) as Json)["error"], "string");
  });

  it("names the file when demo mode cannot read it", async () => {
    const notSample = await call("POST", "/playground/extract", {
      filename: "my-scan.pdf",
      fileBase64: Buffer.from("%PDF-1.4\n% not a sample\n").toString("base64"),
    });
    assert.equal(notSample.body["status"], "error");
    assert.match(String(notSample.body["errorMessage"]), /my-scan\.pdf is not one of them/);

    const notPdf = await call("POST", "/playground/extract", {
      filename: "notes.txt",
      fileBase64: Buffer.from("plain text").toString("base64"),
    });
    assert.match(String(notPdf.body["errorMessage"]), /^notes\.txt is not a PDF/);

    // Every sample is one page. The two refused files must not pull that down.
    const summary = await call("GET", "/usage/summary");
    assert.equal(summary.body["avgPagesPerDoc"], 1);
  });

  it("issues sk_test_ keys that work against /v1/extract until revoked", async () => {
    const created = await call("POST", "/keys", { name: "test" });
    const secret = created.body["secret"] as string;
    assert.match(secret, /^sk_test_/);

    const form = new FormData();
    form.append("file", new Blob([readFileSync(fromRoot("samples", "bank-statement.pdf"))], { type: "application/pdf" }), "bank-statement.pdf");
    form.append("schema", readFileSync(fromRoot("samples", "bank-statement.schema.json"), "utf8"));
    const ok = await fetch(`${base}/v1/extract`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: form,
    });
    assert.equal(ok.status, 200);
    const okBody = (await ok.json()) as Json;
    assert.equal(okBody["schemaValid"], true);
    assert.equal(okBody["retryCount"], 1);

    const keyId = (created.body["key"] as Json)["id"] as string;
    const revoked = await call("DELETE", `/keys/${keyId}`);
    assert.equal(revoked.status, 204);
    const denied = await fetch(`${base}/v1/extract`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: form,
    });
    assert.equal(denied.status, 401);

    const stats = await call("GET", "/admin/stats");
    assert.equal(stats.body["apiKeys"], 0, "revoked keys are not counted as active");
  });

  it("counts an item as a success only once a reviewer approves it", async () => {
    const successes = async () => {
      const s = (await call("GET", "/usage/summary")).body;
      return { calls: s["totalCalls"] as number, ok: Math.round((s["successRate"] as number) * (s["totalCalls"] as number)) };
    };
    const before = await successes();
    const trade = await call("POST", "/playground/extract", samplePayload("trade-confirmation"));
    assert.equal(trade.body["status"], "success");
    assert.equal(trade.body["reviewStatus"], "pending");
    const waiting = await successes();
    assert.deepEqual(waiting, { calls: before.calls + 1, ok: before.ok });

    const id = trade.body["id"] as string;
    const claimed = await call("POST", `/reviews/${id}/claim`);
    await call("POST", `/reviews/${id}/submit`, {
      action: "approve",
      correctedData: { ...(claimed.body["resultJson"] as Json), settlementDate: "2026-04-15" },
    });
    assert.deepEqual(await successes(), { calls: before.calls + 1, ok: before.ok + 1 });

    // A new key has review routing off, so a document that still fails after
    // the retry goes straight back to the caller. That is not a success either.
    const created = await call("POST", "/keys", { name: "no routing" });
    const form = new FormData();
    form.append("file", new Blob([readFileSync(fromRoot("samples", "trade-confirmation.pdf"))], { type: "application/pdf" }), "trade-confirmation.pdf");
    form.append("schema", readFileSync(fromRoot("samples", "trade-confirmation.schema.json"), "utf8"));
    const res = await fetch(`${base}/v1/extract`, {
      method: "POST",
      headers: { Authorization: `Bearer ${created.body["secret"] as string}` },
      body: form,
    });
    assert.equal(res.headers.get("x-schema-validation"), "invalid");
    const returned = (await res.json()) as Json;
    assert.equal(returned["schemaValid"], false);
    assert.equal(returned["reviewStatus"], null);
    assert.deepEqual(await successes(), { calls: before.calls + 2, ok: before.ok + 1 });
    const keyId = (created.body["key"] as Json)["id"] as string;
    assert.equal((await call("DELETE", `/keys/${keyId}`)).status, 204);
  });
});
