import {
  GoogleGenAI,
  MediaResolution,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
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

function isUnsupportedConfigError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("thinking") ||
    msg.includes("media_resolution") ||
    msg.includes("mediaresolution")
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logTokenUsageIfEnabled(
  model: string,
  usage?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  }
) {
  if (process.env.DEBUG_GEMINI_TOKENS !== "1" || !usage) return;
  console.log(
    `[GeminiTokens] model=${model} in=${usage.promptTokenCount ?? 0} out=${usage.candidatesTokenCount ?? 0} thought=${usage.thoughtsTokenCount ?? 0}`
  );
}

function buildModelFallbackChain(params: {
  model: string;
  fallbackModel?: string;
  fallbackModels?: string[];
  preferLite?: boolean;
}): string[] {
  const stableTail = params.preferLite
    ? [AI_MODELS.triageStable, AI_MODELS.writerStable, AI_MODELS.writerFallback]
    : [AI_MODELS.writerFallback, AI_MODELS.writerStable, AI_MODELS.triage, AI_MODELS.triageStable];

  return Array.from(
    new Set(
      [
        params.model,
        params.fallbackModel,
        ...(params.fallbackModels || []),
        ...stableTail,
      ].filter((m): m is string => Boolean(m))
    )
  );
}

async function runStructuredCallWithRetries<T>(params: {
  models: string[];
  systemInstruction: string;
  contents: string | Array<{ role: "user"; parts: Part[] }>;
  responseSchema?: GenerateContentConfig["responseSchema"];
  temperature: number;
  maxOutputTokens?: number;
  thinkingBudget?: number;
  mediaResolution?: MediaResolution;
  emptyFailureLabel: string;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = getGenAIClient();
  let lastError: unknown;

  for (const model of params.models) {
    let allowExtraTuning = true;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            temperature: params.temperature,
            responseMimeType: "application/json",
            ...(params.maxOutputTokens
              ? { maxOutputTokens: params.maxOutputTokens }
              : {}),
            ...(allowExtraTuning && typeof params.thinkingBudget === "number"
              ? { thinkingConfig: { thinkingBudget: params.thinkingBudget } }
              : {}),
            ...(allowExtraTuning && params.mediaResolution
              ? { mediaResolution: params.mediaResolution }
              : {}),
            ...(params.responseSchema
              ? { responseSchema: params.responseSchema }
              : {}),
          },
        });

        logTokenUsageIfEnabled(model, response.usageMetadata);
        const text = response.text;
        if (!text) {
          throw new Error(`Empty response from model ${model}`);
        }

        const data = extractJsonFromText<T>(text);
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;
        if (attempt === 0 && allowExtraTuning && isUnsupportedConfigError(err)) {
          allowExtraTuning = false;
          continue;
        }
        if (attempt === 0 && isTransientDemandError(err)) {
          // Small jittered backoff before retry/fallback on 503/429 high-demand spikes
          await sleep(1000 + Math.floor(Math.random() * 600));
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(params.emptyFailureLabel);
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
  thinkingBudget?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const models = buildModelFallbackChain({
    model: params.model,
    fallbackModel: params.fallbackModel,
    fallbackModels: params.fallbackModels,
    preferLite: params.model === AI_MODELS.triage,
  });

  return runStructuredCallWithRetries<T>({
    models,
    systemInstruction: params.systemInstruction,
    contents: params.prompt,
    responseSchema: params.responseSchema,
    temperature: params.temperature ?? 0.85,
    maxOutputTokens: params.maxOutputTokens,
    thinkingBudget: params.thinkingBudget,
    emptyFailureLabel: "Gemini structured generation failed.",
  });
}

export function getWriterModels() {
  return {
    primary: AI_MODELS.writerPrimary,
    fallback: AI_MODELS.writerFallback,
  };
}

/**
 * Multimodal structured JSON helper for analyzing uploaded images and videos
 * alongside user context using Gemini (`@google/genai`) with token-saving resolution & thinking caps.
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
  thinkingBudget?: number;
  mediaResolution?: MediaResolution;
}): Promise<{ data: T; modelUsed: string }> {
  const models = buildModelFallbackChain({
    model: params.model,
    fallbackModel: params.fallbackModel,
    fallbackModels: params.fallbackModels,
  });

  return runStructuredCallWithRetries<T>({
    models,
    systemInstruction: params.systemInstruction,
    contents: [{ role: "user", parts: params.parts }],
    responseSchema: params.responseSchema,
    temperature: params.temperature ?? 0.72,
    maxOutputTokens: params.maxOutputTokens,
    thinkingBudget: params.thinkingBudget,
    mediaResolution: params.mediaResolution,
    emptyFailureLabel: "Gemini multimodal analysis failed.",
  });
}

export { MediaResolution };
