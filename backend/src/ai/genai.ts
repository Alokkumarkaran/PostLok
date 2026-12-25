import crypto from "node:crypto";
import {
  GoogleGenAI,
  MediaResolution,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { AI_MODELS } from "../shared/constants";

// Lightweight in-memory SHA-256 LRU JSON cache to avoid paying tokens for repeated identical prompts
const JSON_CACHE_MAX = 250;
const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
const jsonResponseCache = new Map<
  string,
  { data: unknown; modelUsed: string; expiresAt: number }
>();

const tokenUsageStats = {
  totalCalls: 0,
  cacheHits: 0,
  promptTokens: 0,
  outputTokens: 0,
  thoughtTokens: 0,
};

interface ModelCircuitEntry {
  openUntil: number;
  reason: string;
  failures: number;
}

const modelCircuitMap = new Map<string, ModelCircuitEntry>();

function isCircuitOpen(model: string): ModelCircuitEntry | null {
  const entry = modelCircuitMap.get(model);
  if (!entry) return null;
  if (entry.openUntil <= Date.now()) {
    modelCircuitMap.delete(model);
    return null;
  }
  return entry;
}

function recordModelSuccess(model: string) {
  modelCircuitMap.delete(model);
}

function recordModelFailure(model: string, err: unknown) {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  const prev = modelCircuitMap.get(model);
  const failures = (prev?.failures ?? 0) + 1;

  let cooldownMs = 0;
  let reason = "error";
  if (msg.includes("404") || msg.includes("not found") || msg.includes("does not exist")) {
    cooldownMs = 60 * 60 * 1000; // 60 min for missing/unsupported model IDs
    reason = "404 model unavailable";
  } else if (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota")) {
    cooldownMs = 90 * 1000; // 90s for rate/quota exhaustion
    reason = "429 quota/rate limit";
  } else if (msg.includes("timed out") || msg.includes("timeout")) {
    cooldownMs = 60 * 1000; // 60s when model hangs
    reason = "timeout";
  } else if (msg.includes("503") || msg.includes("unavailable") || msg.includes("high demand")) {
    cooldownMs = 45 * 1000; // 45s on overload spikes
    reason = "503 high demand";
  } else if (failures >= 2) {
    cooldownMs = 30 * 1000;
    reason = "repeated errors";
  }

  if (cooldownMs > 0) {
    modelCircuitMap.set(model, {
      openUntil: Date.now() + cooldownMs,
      reason,
      failures,
    });
  }
}

export function getGeminiCircuitStatus() {
  const now = Date.now();
  const open: Array<{ model: string; reason: string; retryInSec: number }> = [];
  for (const [model, entry] of modelCircuitMap.entries()) {
    if (entry.openUntil > now) {
      open.push({
        model,
        reason: entry.reason,
        retryInSec: Math.ceil((entry.openUntil - now) / 1000),
      });
    } else {
      modelCircuitMap.delete(model);
    }
  }
  return open;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function getGeminiTokenStats() {
  return { ...tokenUsageStats, cacheSize: jsonResponseCache.size };
}

function getCachedJson<T>(key: string): { data: T; modelUsed: string } | null {
  const hit = jsonResponseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    jsonResponseCache.delete(key);
    return null;
  }
  tokenUsageStats.cacheHits += 1;
  return { data: hit.data as T, modelUsed: hit.modelUsed };
}

function setCachedJson(
  key: string,
  data: unknown,
  modelUsed: string,
  ttlMs = DEFAULT_CACHE_TTL_MS
) {
  if (jsonResponseCache.size >= JSON_CACHE_MAX) {
    const oldestKey = jsonResponseCache.keys().next().value;
    if (oldestKey) jsonResponseCache.delete(oldestKey);
  }
  jsonResponseCache.set(key, { data, modelUsed, expiresAt: Date.now() + ttlMs });
}

function buildCacheDigest(parts: {
  model: string;
  systemInstruction: string;
  contents: string;
  customKey?: string;
}): string {
  const seed = parts.customKey
    ? `k:${parts.customKey}`
    : `${parts.model}|${parts.systemInstruction}|${parts.contents}`;
  return crypto.createHash("sha256").update(seed).digest("hex");
}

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

  const tryParse = (candidate: string): T =>
    JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1")) as T;

  try {
    return tryParse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return tryParse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Model response did not contain valid JSON.");
  }
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes("404") || msg.includes("not found") || msg.includes("does not exist");
}

function isQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota");
}

function isTimeoutError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes("timed out") || msg.includes("timeout");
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
  if (!usage) return;
  tokenUsageStats.totalCalls += 1;
  tokenUsageStats.promptTokens += usage.promptTokenCount ?? 0;
  tokenUsageStats.outputTokens += usage.candidatesTokenCount ?? 0;
  tokenUsageStats.thoughtTokens += usage.thoughtsTokenCount ?? 0;

  if (process.env.DEBUG_GEMINI_TOKENS !== "1") return;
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
  timeoutMs?: number;
  onStatus?: (msg: string) => void;
  emptyFailureLabel: string;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = getGenAIClient();
  let lastError: unknown;

  // Prefer healthy (closed-circuit) models first; if all tripped, try stable tail so we always attempt recovery
  const healthyModels = params.models.filter((m) => !isCircuitOpen(m));
  const candidateModels =
    healthyModels.length > 0
      ? healthyModels
      : params.models.slice(-2);

  if (healthyModels.length < params.models.length && params.onStatus) {
    const skipped = params.models
      .filter((m) => isCircuitOpen(m))
      .map((m) => `${m} (${isCircuitOpen(m)?.reason})`)
      .join(", ");
    params.onStatus(`Skipping paused model(s): ${skipped}`);
  }

  for (const model of candidateModels) {
    let allowExtraTuning = true;
    const isLite =
      model === AI_MODELS.triage || model === AI_MODELS.triageStable;
    const callTimeoutMs =
      params.timeoutMs ?? (isLite ? 22_000 : 38_000);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        params.onStatus?.(
          attempt === 0
            ? `Calling ${model} (timeout ${Math.round(callTimeoutMs / 1000)}s)...`
            : `Retrying ${model} (attempt 2/2)...`
        );

        const response = await withTimeout(
          ai.models.generateContent({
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
          }),
          callTimeoutMs,
          `Gemini ${model}`
        );

        logTokenUsageIfEnabled(model, response.usageMetadata);
        const text = response.text;
        if (!text) {
          throw new Error(`Empty response from model ${model}`);
        }

        const data = extractJsonFromText<T>(text);
        recordModelSuccess(model);
        params.onStatus?.(`JSON received cleanly from ${model}.`);
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;
        const shortErr = (err instanceof Error ? err.message : String(err)).slice(0, 90);

        if (attempt === 0 && allowExtraTuning && isUnsupportedConfigError(err)) {
          allowExtraTuning = false;
          params.onStatus?.(`${model} rejected tuning flag; retrying standard JSON mode...`);
          continue;
        }
        // Fail fast to next model on 404, 429 quota, or hang timeout — never stall on a broken model!
        if (isModelNotFoundError(err) || isQuotaError(err) || isTimeoutError(err)) {
          recordModelFailure(model, err);
          console.warn(`[Gemini] ${model} failed (${shortErr}); switching to fallback model.`);
          params.onStatus?.(`${model} failed (${shortErr}) — switching to fallback...`);
          break;
        }
        if (attempt === 0 && isTransientDemandError(err)) {
          params.onStatus?.(`${model} busy (503); brief pause before retry...`);
          await sleep(1100 + Math.floor(Math.random() * 600));
          continue;
        }
        recordModelFailure(model, err);
        params.onStatus?.(`${model} error (${shortErr}) — trying next model...`);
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
  timeoutMs?: number;
  onStatus?: (msg: string) => void;
  cacheKey?: string;
  cacheTtlMs?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const temperature = params.temperature ?? 0.85;
  const shouldCache = Boolean(params.cacheKey) || temperature <= 0.3;
  const digest = shouldCache
    ? buildCacheDigest({
        model: params.model,
        systemInstruction: params.systemInstruction,
        contents: params.prompt,
        customKey: params.cacheKey,
      })
    : "";

  if (digest) {
    const cached = getCachedJson<T>(digest);
    if (cached) {
      params.onStatus?.(`Cache hit (${cached.modelUsed}) — 0 tokens spent.`);
      return cached;
    }
  }

  const isLiteModel =
    params.model === AI_MODELS.triage || params.model === AI_MODELS.triageStable;

  const models = buildModelFallbackChain({
    model: params.model,
    fallbackModel: params.fallbackModel,
    fallbackModels: params.fallbackModels,
    preferLite: isLiteModel,
  });

  const result = await runStructuredCallWithRetries<T>({
    models,
    systemInstruction: params.systemInstruction,
    contents: params.prompt,
    responseSchema: params.responseSchema,
    temperature,
    maxOutputTokens: params.maxOutputTokens,
    // Default thinkingBudget to 0 on lightweight/triage models to eliminate wasted reasoning tokens
    thinkingBudget:
      typeof params.thinkingBudget === "number"
        ? params.thinkingBudget
        : isLiteModel
          ? 0
          : undefined,
    timeoutMs: params.timeoutMs,
    onStatus: params.onStatus,
    emptyFailureLabel: "Gemini structured generation failed.",
  });

  if (digest) {
    setCachedJson(digest, result.data, result.modelUsed, params.cacheTtlMs);
  }
  return result;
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
  timeoutMs?: number;
  onStatus?: (msg: string) => void;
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
    timeoutMs: params.timeoutMs ?? 55_000,
    onStatus: params.onStatus,
    emptyFailureLabel: "Gemini multimodal analysis failed.",
  });
}

export { MediaResolution };
