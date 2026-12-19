import type { ChatCompletionContentPart } from "openai/resources/chat/completions";
import { getOpenAi, OPENAI_MODEL } from "./openai";

export interface InferSchemaInput {
  filename: string;
  fileBase64: string;
}

export interface InferSchemaOutput {
  schemaJson: Record<string, unknown>;
  suggestedName: string;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMs: number;
}

const COST_PER_1K_INPUT_CENTS = 0.025;
const COST_PER_1K_OUTPUT_CENTS = 0.2;
const MIN_BILLED_CENTS = 1;

const SYSTEM = `You are a JSON Schema designer. The user uploads a single PDF.
Return STRICT JSON with two keys:
  - "suggestedName": a short, human-readable label for this document type (e.g. "Vendor Invoice", "Lab Report"). 1-60 chars, Title Case.
  - "schema": a draft-07 compatible JSON Schema describing the structured data fields one would extract from documents like this.

Rules for the schema:
- "type": "object" at the root with a "properties" object.
- Pick 5-25 fields covering the high-signal data (identifiers, parties, dates, totals, line items if applicable).
- Use snake_case keys.
- For each property include "type" (one of "string", "number", "integer", "boolean", "array", "object") and a short "description".
- For monetary or quantity fields use "number".
- For dates use {"type": "string", "format": "date"}.
- For repeating rows (line items, transactions) use "type": "array" with an "items" object.
- Mark genuinely required fields in a "required" array. Be conservative — only include fields that are essentially always present.
- Do NOT include $schema, $id, or examples.
- Output JSON only — no markdown, no commentary.`;

export async function inferSchemaFromPdf(
  input: InferSchemaInput,
): Promise<InferSchemaOutput> {
  const start = Date.now();
  const dataUrl = input.fileBase64.startsWith("data:")
    ? input.fileBase64
    : `data:application/pdf;base64,${input.fileBase64}`;

  const userParts: ChatCompletionContentPart[] = [
    {
      type: "text",
      text:
        `Filename: ${input.filename}.\n` +
        `Inspect the document and emit the JSON described in the system prompt.`,
    },
    {
      type: "file",
      file: { filename: input.filename, file_data: dataUrl },
    },
  ];

  const response = await getOpenAi().chat.completions.create({
    model: OPENAI_MODEL,
    max_completion_tokens: 4096,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: userParts },
    ],
  });

  const content = response.choices[0]?.message?.content ?? "{}";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Schema inference returned invalid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Schema inference returned a non-object");
  }
  const obj = parsed as Record<string, unknown>;
  const schema = obj["schema"];
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    throw new Error("Schema inference response is missing a valid 'schema' object");
  }
  let suggestedName =
    typeof obj["suggestedName"] === "string"
      ? (obj["suggestedName"] as string).trim()
      : "";
  if (!suggestedName) suggestedName = "Inferred Schema";
  if (suggestedName.length > 60) suggestedName = suggestedName.slice(0, 60);

  const inputTokens = response.usage?.prompt_tokens ?? 0;
  const outputTokens = response.usage?.completion_tokens ?? 0;
  const cost =
    (inputTokens / 1000) * COST_PER_1K_INPUT_CENTS +
    (outputTokens / 1000) * COST_PER_1K_OUTPUT_CENTS;
  const costCents = Math.max(MIN_BILLED_CENTS, Math.ceil(cost));

  return {
    schemaJson: schema as Record<string, unknown>,
    suggestedName,
    inputTokens,
    outputTokens,
    costCents,
    latencyMs: Date.now() - start,
  };
}
