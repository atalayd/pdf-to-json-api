import OpenAI from "openai";

let client: OpenAI | null = null;

export const OPENAI_MODEL = process.env["OPENAI_MODEL"] ?? "gpt-5-mini";

export function getOpenAi(): OpenAI {
  const apiKey = process.env["OPENAI_API_KEY"];
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  client ??= new OpenAI({
    apiKey,
    baseURL: process.env["OPENAI_BASE_URL"] || undefined,
  });
  return client;
}
