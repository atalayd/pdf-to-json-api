import type { ChatCompletionContentPart } from "openai/resources/chat/completions";
import Ajv2020, { type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import draft7MetaSchema from "ajv/dist/refs/json-schema-draft-07.json" with { type: "json" };
import { getOpenAi, OPENAI_MODEL } from "./openai";
import { mockLatencyMs, mockReply } from "./mockModel";
import { detectSample, isPdfBytes } from "./samples";
import { runtimeMode } from "./runtime";

export interface ExtractInput {
  filename: string;
  fileBase64: string;
  documentType?: string;
  schemaJson?: Record<string, unknown> | null;
}

// One model call and what the schema check said about it. The audit trail
// stores these so a reviewer can see what the first read got wrong and what
// the retry changed.
export interface ExtractAttempt {
  attempt: 1 | 2;
  data: Record<string, unknown> | null;
  schemaValid: boolean | null;
  validationErrors: string[];
  latencyMs: number;
}

export interface ExtractOutput {
  result: Record<string, unknown> | null;
  pages: number;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMs: number;
  detectedDocumentType: string | null;
  // null = no schema or shorthand; true/false = validated against a JSON Schema
  schemaValid: boolean | null;
  validationErrors: string[] | null;
  retryCount: number; // 0 or 1
  attempts: ExtractAttempt[];
  model: string;
}

export class MockModeFileError extends Error {
  constructor(filename: string, isPdf: boolean) {
    super(
      isPdf
        ? `Demo mode can only read the three sample PDFs, and ${filename} is not one of them. Use a file from the samples folder, or set OPENAI_API_KEY to read your own.`
        : `${filename} is not a PDF. Demo mode reads the three sample PDFs in the samples folder.`,
    );
  }
}

// gpt-5-mini pricing approx (cents per 1k tokens)
const COST_PER_1K_INPUT_CENTS = 0.025;
const COST_PER_1K_OUTPUT_CENTS = 0.2;
const MIN_BILLED_CENTS = 1;

const SYSTEM = `You are a document extraction engine. The user uploads a PDF and you return strict JSON.
- Always respond with valid JSON only, no commentary.
- Top-level keys: "documentType" (string), "pages" (integer), "data" (object with extracted fields).
- If the user supplies a schema, your "data" object MUST conform to that schema exactly. Do not invent fields. Use null for missing values rather than omitting required keys.
- If the user does not supply a schema, infer reasonable fields based on the documentType.
- Be conservative: leave a field null if not present in the document. Never hallucinate values.`;

// Draft 2020-12 is the default. The draft-07 meta-schema is added so schemas
// that declare draft-07 still compile instead of silently skipping the check.
const ajv = new Ajv2020({
  allErrors: true,
  strict: false, // tolerate user schemas that include unknown keywords
  coerceTypes: false, // we want truthful invalid signals, not silent fixes
  useDefaults: false,
});
ajv.addMetaSchema(draft7MetaSchema);
addFormats.default(ajv);

const validatorCache = new Map<string, ValidateFunction>();
const VALIDATOR_CACHE_MAX = 256;

// Resource-exhaustion guards on user-supplied schemas.
const MAX_SCHEMA_BYTES = 64 * 1024;
const MAX_SCHEMA_DEPTH = 12;

function schemaDepth(value: unknown, current = 0): number {
  if (current > MAX_SCHEMA_DEPTH) return current;
  if (value === null || typeof value !== "object") return current;
  let max = current;
  const children = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  for (const v of children) {
    const d = schemaDepth(v, current + 1);
    if (d > max) max = d;
    if (max > MAX_SCHEMA_DEPTH) return max;
  }
  return max;
}

export function getValidator(schema: Record<string, unknown>): ValidateFunction | null {
  if (!looksLikeJsonSchema(schema)) return null;
  let serialized: string;
  try {
    serialized = stableStringify(schema);
  } catch {
    return null;
  }
  if (serialized.length > MAX_SCHEMA_BYTES) return null;
  if (schemaDepth(schema) > MAX_SCHEMA_DEPTH) return null;

  const hit = validatorCache.get(serialized);
  if (hit) {
    validatorCache.delete(serialized);
    validatorCache.set(serialized, hit);
    return hit;
  }
  try {
    const v = ajv.compile(schema);
    if (validatorCache.size >= VALIDATOR_CACHE_MAX) {
      const oldest = validatorCache.keys().next().value;
      if (oldest !== undefined) validatorCache.delete(oldest);
    }
    validatorCache.set(serialized, v);
    return v;
  } catch {
    // Not a compilable JSON Schema (e.g. shorthand). Fall through to "no validation".
    return null;
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

// Used to tell real schemas from the docs-style shorthand
// `{ "totalAmount": "number" }`. Ajv in non-strict mode would compile the
// shorthand as a schema that matches anything and report a false pass.
const JSON_SCHEMA_KEYWORDS = new Set([
  "$schema", "$ref", "$id", "$defs", "definitions",
  "type", "properties", "items", "prefixItems", "required", "enum", "const",
  "oneOf", "anyOf", "allOf", "not", "if", "then", "else",
  "additionalProperties", "patternProperties", "propertyNames",
  "minProperties", "maxProperties", "dependentRequired", "dependentSchemas",
  "unevaluatedProperties",
  "minItems", "maxItems", "uniqueItems", "contains", "minContains",
  "maxContains", "unevaluatedItems",
  "minLength", "maxLength", "pattern", "format",
  "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "title", "description", "default", "examples",
]);

function looksLikeJsonSchema(schema: Record<string, unknown>): boolean {
  return Object.keys(schema).some((k) => JSON_SCHEMA_KEYWORDS.has(k));
}

// Every message starts with the JSON pointer of the field it is about, so the
// web app can mark that field. Ajv reports a missing or an extra property
// against its parent; we point at the property itself instead.
export function formatAjvErrors(errors: ErrorObject[] | null | undefined): string[] {
  if (!errors || errors.length === 0) return [];
  return errors.slice(0, 25).map((e) => {
    if (e.keyword === "required") {
      const missing = (e.params as { missingProperty?: string }).missingProperty ?? "?";
      return `${e.instancePath}/${missing} is required`;
    }
    if (e.keyword === "additionalProperties") {
      const extra = (e.params as { additionalProperty?: string }).additionalProperty ?? "?";
      return `${e.instancePath}/${extra} is not in the schema`;
    }
    const path = e.instancePath || "(root)";
    return `${path} ${e.message ?? "is invalid"}`.trim();
  });
}

export function validateAgainst(
  schema: Record<string, unknown> | null | undefined,
  data: unknown,
): { checked: boolean; valid: boolean; errors: string[] } {
  const validator = schema ? getValidator(schema) : null;
  if (!validator) return { checked: false, valid: true, errors: [] };
  const valid = validator(data) === true;
  return { checked: true, valid, errors: valid ? [] : formatAjvErrors(validator.errors) };
}

type ModelReply = {
  parsed: Record<string, unknown> | null;
  inputTokens: number;
  outputTokens: number;
};

type ModelCall = (retryFeedback: string | null) => Promise<ModelReply>;

function openAiCall(input: ExtractInput): ModelCall {
  const dataUrl = input.fileBase64.startsWith("data:")
    ? input.fileBase64
    : `data:application/pdf;base64,${input.fileBase64}`;
  const userParts: ChatCompletionContentPart[] = [
    {
      type: "text",
      text:
        `Document type hint: ${input.documentType ?? "auto"}.\n` +
        `Filename: ${input.filename}.\n` +
        (input.schemaJson
          ? `Required output schema for the "data" field:\n${JSON.stringify(input.schemaJson, null, 2)}\n`
          : "Infer a sensible schema from the document content.\n") +
        `Return ONLY valid JSON.`,
    },
    { type: "file", file: { filename: input.filename, file_data: dataUrl } },
  ];

  return async (retryFeedback) => {
    const messages: Parameters<ReturnType<typeof getOpenAi>["chat"]["completions"]["create"]>[0]["messages"] = [
      { role: "system", content: SYSTEM },
      { role: "user", content: userParts },
    ];
    if (retryFeedback) {
      messages.push({
        role: "user",
        content:
          `Your previous response did not validate against the required schema. ` +
          `Fix these specific issues and re-emit the FULL JSON object (same shape as before, with corrections):\n` +
          retryFeedback,
      });
    }
    const response = await getOpenAi().chat.completions.create({
      model: OPENAI_MODEL,
      max_completion_tokens: 8192,
      response_format: { type: "json_object" },
      messages,
    });
    const content = response.choices[0]?.message?.content ?? "{}";
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = null;
    }
    return {
      parsed,
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
    };
  };
}

function mockCall(input: ExtractInput): ModelCall {
  const sample = detectSample(input.fileBase64);
  if (!sample) throw new MockModeFileError(input.filename, isPdfBytes(input.fileBase64));
  return async (retryFeedback) => {
    await new Promise((resolve) => setTimeout(resolve, mockLatencyMs()));
    const reply = mockReply(sample.id, retryFeedback ? 2 : 1);
    return { parsed: reply.body, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };
  };
}

function dataSubtree(obj: Record<string, unknown> | null): Record<string, unknown> | null {
  const data = obj?.["data"];
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

const MISSING_DATA = '(root) response is missing the required "data" object';

export async function extractFromPdf(input: ExtractInput): Promise<ExtractOutput> {
  const mode = runtimeMode().model;
  const call = mode === "openai" ? openAiCall(input) : mockCall(input);
  const validator = input.schemaJson ? getValidator(input.schemaJson) : null;
  const start = Date.now();

  const runAttempt = async (attempt: 1 | 2, feedback: string | null) => {
    const t0 = Date.now();
    const reply = await call(feedback);
    const data = dataSubtree(reply.parsed);
    let schemaValid: boolean | null = null;
    let errors: string[] = [];
    if (validator) {
      schemaValid = data !== null && validator(data) === true;
      if (!schemaValid) errors = data === null ? [MISSING_DATA] : formatAjvErrors(validator.errors);
    }
    const record: ExtractAttempt = {
      attempt,
      data,
      schemaValid,
      validationErrors: errors,
      latencyMs: Date.now() - t0,
    };
    return { reply, record };
  };

  const first = await runAttempt(1, null);
  const attempts: ExtractAttempt[] = [first.record];
  let last = first;
  if (first.record.schemaValid === false) {
    // One retry, with the exact validation errors sent back to the model.
    const feedback = first.record.validationErrors.map((e) => ` - ${e}`).join("\n");
    last = await runAttempt(2, feedback);
    attempts.push(last.record);
  }

  const inputTokens = attempts.length === 2 ? first.reply.inputTokens + last.reply.inputTokens : first.reply.inputTokens;
  const outputTokens = attempts.length === 2 ? first.reply.outputTokens + last.reply.outputTokens : first.reply.outputTokens;
  const cost =
    (inputTokens / 1000) * COST_PER_1K_INPUT_CENTS +
    (outputTokens / 1000) * COST_PER_1K_OUTPUT_CENTS;

  const parsed = last.reply.parsed;
  const pages = typeof parsed?.["pages"] === "number" ? (parsed["pages"] as number) : 0;
  const detectedDocumentType =
    typeof parsed?.["documentType"] === "string" ? (parsed["documentType"] as string) : null;

  return {
    result: last.record.data ?? parsed,
    pages: Math.max(pages, 1),
    inputTokens,
    outputTokens,
    // The route layer applies the billing policy (zero-bill on validation
    // failure, within a daily quota). See lib/schemaPolicy.ts.
    costCents: Math.max(MIN_BILLED_CENTS, Math.ceil(cost)),
    latencyMs: Date.now() - start,
    detectedDocumentType,
    schemaValid: last.record.schemaValid,
    validationErrors: last.record.schemaValid === false ? last.record.validationErrors : null,
    retryCount: attempts.length - 1,
    attempts,
    model: mode === "openai" ? OPENAI_MODEL : "mock",
  };
}
