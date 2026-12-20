import { GoogleGenAI, type GenerateContentConfig, type Part } from "@google/genai";
import { AI_MODELS } from "../shared/constants";

export class GeminiNotConfiguredError extends Error {
  constructor(
    message = "GEMINI_API_KEY is not configured. Add your Gemini API key in .env.local."
  ) {
    super(message);
    this.name = "GeminiNotConfiguredError";
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== "your_gemini_api_key_here");
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

export function getGenAIClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiNotConfiguredError();
  }
  const key = process.env.GEMINI_API_KEY!.trim();
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({ apiKey: key });
    cachedKey = key;
  }
  return cachedClient;
}

export function extractJsonFromText<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error("Model response did not contain valid JSON.");
  }
}

function isTransientDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.toLowerCase().includes("high demand") ||
    msg.toLowerCase().includes("unavailable") ||
    msg.toLowerCase().includes("resource_exhausted")
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateStructuredJson<T>(params: {
  model: string;
  fallbackModel?: string;
  fallbackModels?: string[];
  systemInstruction: string;
  prompt: string;
  responseSchema?: GenerateContentConfig["responseSchema"];
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = getGenAIClient();
  const modelsToTry = Array.from(
    new Set(
      [
        params.model,
        params.fallbackModel,
        ...(params.fallbackModels || []),
        AI_MODELS.writerFallback,
        AI_MODELS.triage,
      ].filter((m): m is string => Boolean(m))
    )
  );

  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            temperature: params.temperature ?? 0.85,
            responseMimeType: "application/json",
            ...(params.maxOutputTokens
              ? { maxOutputTokens: params.maxOutputTokens }
              : {}),
            ...(params.responseSchema
              ? { responseSchema: params.responseSchema }
              : {}),
          },
        });

        const text = response.text;
        if (!text) {
          throw new Error(`Empty response from model ${model}`);
        }

        const data = extractJsonFromText<T>(text);
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;
        if (attempt === 0 && isTransientDemandError(err)) {
          await sleep(1100);
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Gemini structured generation failed.");
}

export function getWriterModels() {
  return {
    primary: AI_MODELS.writerPrimary,
    fallback: AI_MODELS.writerFallback,
  };
}

/**
 * Multimodal structured JSON helper for analyzing uploaded images and videos
 * alongside user context using Gemini (`@google/genai`).
 */
export async function generateStructuredJsonMultimodal<T>(params: {
  model: string;
  fallbackModel?: string;
  fallbackModels?: string[];
  systemInstruction: string;
  parts: Part[];
  responseSchema?: GenerateContentConfig["responseSchema"];
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = getGenAIClient();
  const modelsToTry = Array.from(
    new Set(
      [
        params.model,
        params.fallbackModel,
        ...(params.fallbackModels || []),
        AI_MODELS.writerFallback,
        AI_MODELS.triage,
      ].filter((m): m is string => Boolean(m))
    )
  );

  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: params.parts }],
          config: {
            systemInstruction: params.systemInstruction,
            temperature: params.temperature ?? 0.75,
            responseMimeType: "application/json",
            ...(params.maxOutputTokens
              ? { maxOutputTokens: params.maxOutputTokens }
              : {}),
            ...(params.responseSchema
              ? { responseSchema: params.responseSchema }
              : {}),
          },
        });

        const text = response.text;
        if (!text) {
          throw new Error(`Empty response from model ${model}`);
        }

        const data = extractJsonFromText<T>(text);
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;
        if (attempt === 0 && isTransientDemandError(err)) {
          await sleep(1200);
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Gemini multimodal analysis failed.");
}
