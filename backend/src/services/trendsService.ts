import crypto from "node:crypto";
import { Type } from "@google/genai";
import Parser from "rss-parser";
import { generateStructuredJson, isGeminiConfigured } from "../ai/genai";
import { AI_MODELS } from "../shared/constants";
import type {
  AiTrendPickDTO,
  AiTrendPickResponseDTO,
  IndiaTrendItemDTO,
  IndiaTrendNewsItemDTO,
  IndiaTrendsResponseDTO,
  LocalTrendItemDTO,
  LocalTrendOriginType,
  LocalTrendsResponseDTO,
} from "../shared/types";

const CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute in-memory RSS cache
const MAX_CACHE_ENTRIES = 120;
const FEED_TIMEOUT_MS = 8500;
const USER_AGENT =
  "PostLok-TrendsRadar/1.0 (+https://github.com/Alokkumarkaran/PostLok)";

interface CacheBucket<T> {
  expiresAt: number;
  data: T;
}

const localTrendsCache = new Map<string, CacheBucket<LocalTrendsResponseDTO>>();
let indiaTrendsCache: CacheBucket<IndiaTrendsResponseDTO> | null = null;

interface CustomRssItem {
  title?: string;
  link?: string;
  pubDate?: string;
  isoDate?: string;
  rssSource?: unknown;
  author?: string;
  approxTraffic?: unknown;
  picture?: unknown;
  htNewsItems?: unknown[];
}

const rssParser = new Parser<Record<string, unknown>, CustomRssItem>({
  customFields: {
    item: [
      ["source", "rssSource"],
      ["ht:approx_traffic", "approxTraffic"],
      ["ht:picture", "picture"],
      ["ht:news_item", "htNewsItems", { keepArray: true }],
    ],
  },
});

function buildTrendId(seed: string): string {
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 12);
}

function cleanXmlString(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    if (typeof rec._ === "string") return rec._.trim();
    if (Array.isArray(rec._) && typeof rec._[0] === "string") {
      return rec._[0].trim();
    }
    if (typeof rec.toString === "function") {
      const s = String(rec);
      return s === "[object Object]" ? "" : s.trim();
    }
  }
  return "";
}

/**
 * Strips trailing ` - SourceName` from Google News headlines and separates `source`.
 */
export function normalizeGoogleNewsHeadline(
  rawTitle: string,
  explicitSource?: string,
  fallbackSource = "Google News"
): { headline: string; source: string } {
  const cleanRaw = (rawTitle || "").replace(/\s+/g, " ").trim();
  const cleanExplicit = (explicitSource || "").replace(/\s+/g, " ").trim();

  const lastDashIdx = cleanRaw.lastIndexOf(" - ");
  if (lastDashIdx > 8) {
    const main = cleanRaw.slice(0, lastDashIdx).trim();
    const trailingSource = cleanRaw.slice(lastDashIdx + 3).trim();
    if (trailingSource.length >= 2 && trailingSource.length <= 64) {
      return {
        headline: main || cleanRaw,
        source: trailingSource || cleanExplicit || fallbackSource,
      };
    }
  }

  return {
    headline: cleanRaw,
    source: cleanExplicit || fallbackSource,
  };
}

function normalizeFingerprint(headline: string): string {
  return headline
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96);
}

function toIsoDate(rawDate?: string): string {
  if (!rawDate) return new Date().toISOString();
  const ts = Date.parse(rawDate);
  return Number.isFinite(ts)
    ? new Date(ts).toISOString()
    : new Date().toISOString();
}

async function fetchRssXml(url: string, extraHeaders?: Record<string, string>): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept:
        "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${res.statusText || "Error"})`);
  }
  const text = await res.text();
  if (!text || !text.includes("<")) {
    throw new Error("Feed returned empty or non-XML content");
  }
  return text;
}

export async function parseRssFeedItems(
  xml: string,
  originType: LocalTrendOriginType,
  fallbackSource: string
): Promise<LocalTrendItemDTO[]> {
  const feed = await rssParser.parseString(xml);
  const items: LocalTrendItemDTO[] = [];

  for (const raw of feed.items || []) {
    const url = (raw.link || "").trim();
    const rawTitle = (raw.title || "").trim();
    if (!rawTitle || !url) continue;

    const explicitSource =
      cleanXmlString(raw.rssSource) || (raw.author ? cleanXmlString(raw.author) : "");

    const normalized =
      originType === "reddit"
        ? {
            headline: rawTitle.replace(/\s+/g, " ").trim(),
            source: fallbackSource,
          }
        : normalizeGoogleNewsHeadline(
            rawTitle,
            explicitSource || undefined,
            fallbackSource
          );

    if (!normalized.headline) continue;

    items.push({
      id: buildTrendId(`${originType}:${url}:${normalized.headline}`),
      headline: normalized.headline,
      source: normalized.source || fallbackSource,
      publishedAt: toIsoDate(raw.isoDate || raw.pubDate),
      url,
      originType,
    });
  }

  return items;
}

function sanitizeSubreddit(raw?: string): string {
  return (raw || "")
    .trim()
    .replace(/^https?:\/\/(www\.)?reddit\.com\/r\//i, "")
    .replace(/^\/?r\//i, "")
    .replace(/[^a-zA-Z0-9_]/g, "");
}

function pruneCacheIfNeeded() {
  const now = Date.now();
  for (const [k, v] of localTrendsCache.entries()) {
    if (v.expiresAt <= now) localTrendsCache.delete(k);
  }
  while (localTrendsCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = localTrendsCache.keys().next().value;
    if (!firstKey) break;
    localTrendsCache.delete(firstKey);
  }
}

export async function fetchLocalTrends(params: {
  area: string;
  lang?: "en" | "hi";
  window?: "1h" | "1d" | "7d";
  topic?: string;
  subreddit?: string;
  forceRefresh?: boolean;
}): Promise<LocalTrendsResponseDTO> {
  const area = params.area.trim();
  if (!area) {
    throw new Error("Area parameter is required (e.g., Bihar, Patna, Noida, Delhi).");
  }

  const lang: "en" | "hi" = params.lang === "hi" ? "hi" : "en";
  const windowVal: "1h" | "1d" | "7d" =
    params.window === "1h" || params.window === "7d" ? params.window : "1d";
  const topic = (params.topic || "").trim();
  const cleanSubreddit = sanitizeSubreddit(params.subreddit);

  const cacheKey = `${area.toLowerCase()}|${lang}|${windowVal}|${topic.toLowerCase()}|${cleanSubreddit.toLowerCase()}`;

  if (!params.forceRefresh) {
    const hit = localTrendsCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return {
        ...hit.data,
        cached: true,
      };
    }
  }

  const hl = lang === "hi" ? "hi" : "en-IN";
  const ceidLang = lang === "hi" ? "hi" : "en";
  const searchTerms = [area, topic].filter(Boolean).join(" ");
  const searchQuery = encodeURIComponent(`${searchTerms} when:${windowVal}`);
  const encodedArea = encodeURIComponent(area);

  const googleSearchUrl = `https://news.google.com/rss/search?q=${searchQuery}&hl=${hl}&gl=IN&ceid=IN:${ceidLang}`;
  const googleGeoUrl = `https://news.google.com/rss/headlines/section/geo/${encodedArea}?hl=${hl}&gl=IN&ceid=IN:${ceidLang}`;

  const feedTasks: Array<{
    label: string;
    originType: LocalTrendOriginType;
    fallbackSource: string;
    url: string;
  }> = [
    {
      label: "Google News Search",
      originType: "google-search",
      fallbackSource: "Google News",
      url: googleSearchUrl,
    },
    {
      label: "Google News Geo",
      originType: "google-geo",
      fallbackSource: "Google News Local",
      url: googleGeoUrl,
    },
  ];

  if (cleanSubreddit) {
    feedTasks.push({
      label: `Reddit r/${cleanSubreddit}`,
      originType: "reddit",
      fallbackSource: `Reddit r/${cleanSubreddit}`,
      url: `https://www.reddit.com/r/${encodeURIComponent(cleanSubreddit)}/hot.rss`,
    });
  }

  const settled = await Promise.allSettled(
    feedTasks.map(async (task) => {
      const xml = await fetchRssXml(task.url);
      return parseRssFeedItems(xml, task.originType, task.fallbackSource);
    })
  );

  const warnings: string[] = [];
  const rawCollected: LocalTrendItemDTO[] = [];

  settled.forEach((res, idx) => {
    const task = feedTasks[idx];
    if (res.status === "fulfilled") {
      rawCollected.push(...res.value);
    } else {
      const reason =
        res.reason instanceof Error ? res.reason.message : "Feed unreachable";
      warnings.push(`${task.label} unavailable (${reason})`);
    }
  });

  // Deduplicate cleanly by URL and normalized title
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const deduped: LocalTrendItemDTO[] = [];

  rawCollected.sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );

  for (const item of rawCollected) {
    const cleanUrl = item.url.split("#")[0].trim();
    const titleKey = normalizeFingerprint(item.headline);
    if (!titleKey || seenTitles.has(titleKey) || seenUrls.has(cleanUrl)) {
      continue;
    }
    seenTitles.add(titleKey);
    seenUrls.add(cleanUrl);
    deduped.push(item);
    if (deduped.length >= 45) break;
  }

  const response: LocalTrendsResponseDTO = {
    area,
    lang,
    window: windowVal,
    ...(topic ? { topic } : {}),
    ...(cleanSubreddit ? { subreddit: cleanSubreddit } : {}),
    cached: false,
    fetchedAt: new Date().toISOString(),
    warnings,
    items: deduped,
  };

  if (deduped.length > 0) {
    pruneCacheIfNeeded();
    localTrendsCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: response,
    });
  }

  return response;
}

function readHtField(node: Record<string, unknown>, key: string): string {
  const val = node[key];
  if (typeof val === "string") return val.trim();
  if (Array.isArray(val) && val.length > 0) {
    return cleanXmlString(val[0]);
  }
  return cleanXmlString(val);
}

export async function parseIndiaTrendsXml(xml: string): Promise<IndiaTrendItemDTO[]> {
  const feed = await rssParser.parseString(xml);
  const items: IndiaTrendItemDTO[] = [];

  for (const raw of feed.items || []) {
    const keyword = (raw.title || "").trim();
    if (!keyword) continue;

    const approxTraffic = cleanXmlString(raw.approxTraffic) || "Trending";
    const picture = cleanXmlString(raw.picture) || undefined;
    const rawNewsList = Array.isArray(raw.htNewsItems) ? raw.htNewsItems : [];

    const newsItems: IndiaTrendNewsItemDTO[] = [];
    for (const entry of rawNewsList) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const title = readHtField(rec, "ht:news_item_title");
      const url = readHtField(rec, "ht:news_item_url");
      const source = readHtField(rec, "ht:news_item_source") || "News";
      const snippet = readHtField(rec, "ht:news_item_snippet") || undefined;
      if (title && url) {
        newsItems.push({ title, url, source, snippet });
      }
    }

    const link = (raw.link || newsItems[0]?.url || "").trim();
    items.push({
      id: buildTrendId(`india:${keyword}:${raw.pubDate || ""}`),
      keyword,
      approxTraffic,
      publishedAt: toIsoDate(raw.isoDate || raw.pubDate),
      link,
      picture,
      newsItems: newsItems.slice(0, 3),
    });
  }

  return items.slice(0, 30);
}

export async function fetchIndiaTrends(
  forceRefresh = false
): Promise<IndiaTrendsResponseDTO> {
  if (!forceRefresh && indiaTrendsCache && indiaTrendsCache.expiresAt > Date.now()) {
    return {
      ...indiaTrendsCache.data,
      cached: true,
    };
  }

  const url = "https://trends.google.com/trending/rss?geo=IN";
  const warnings: string[] = [];
  let items: IndiaTrendItemDTO[] = [];

  try {
    const xml = await fetchRssXml(url);
    items = await parseIndiaTrendsXml(xml);
  } catch (err) {
    warnings.push(
      `Google Trends India RSS unavailable (${err instanceof Error ? err.message : "Error"})`
    );
  }

  const payload: IndiaTrendsResponseDTO = {
    cached: false,
    fetchedAt: new Date().toISOString(),
    warnings,
    items,
  };

  if (items.length > 0) {
    indiaTrendsCache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: payload,
    };
  }

  return payload;
}

const AI_TREND_PICK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    picks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          i: { type: Type.NUMBER },
          score: { type: Type.NUMBER },
          hook: { type: Type.STRING },
          cap: { type: Type.STRING },
          angle: { type: Type.STRING },
          why: { type: Type.STRING },
        },
        required: ["i", "score", "hook", "cap", "angle", "why"],
      },
    },
  },
  required: ["picks"],
};

/**
 * Compact JSON Gemini selector: sends indexed headline triples `[{i,h,s}]` with
 * thinkingBudget=0 to pick the Top 3 viral social topics using minimal tokens.
 */
export async function pickTopViralTrendsWithAi(params: {
  area: string;
  lang?: "en" | "hi";
  items: Array<{
    id?: string;
    headline: string;
    source?: string;
    url?: string;
  }>;
}): Promise<AiTrendPickResponseDTO> {
  if (!isGeminiConfigured()) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it in backend/.env to enable AI Top 3 Picks."
    );
  }

  const candidates = (params.items || [])
    .filter((it) => Boolean(it?.headline?.trim()))
    .slice(0, 15);

  if (candidates.length === 0) {
    throw new Error("Provide at least 1 trend headline for AI viral ranking.");
  }

  const targetLang = params.lang === "hi" ? "Hindi (natural Devanagari)" : "English";
  const compactJsonInput = candidates.map((c, idx) => ({
    i: idx,
    h: c.headline.trim().slice(0, 140),
    s: (c.source || "").trim().slice(0, 32),
  }));

  const { data, modelUsed } = await generateStructuredJson<{
    picks: Array<{
      i: number;
      score: number;
      hook: string;
      cap: string;
      angle: string;
      why: string;
    }>;
  }>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.triageStable,
    fallbackModels: [AI_MODELS.writerFallback, AI_MODELS.writerStable],
    systemInstruction: `Viral social producer for ${params.area}. Given compact JSON headlines [{i,h,s}], select the Top 3 highest-engagement topics for Facebook/Reels/Shorts. Output strict compact JSON matching schema: picks (3 items) in ${targetLang} with index i, viral score (0-100), scroll-stopping hook (<=90c), short punchy caption (<=150c), 1-line 9:16 videoAngle, and crisp whyNow.`,
    prompt: JSON.stringify(compactJsonInput),
    responseSchema: AI_TREND_PICK_SCHEMA,
    temperature: 0.45,
    maxOutputTokens: 680,
    thinkingBudget: 0,
  });

  const usedIdx = new Set<number>();
  const picks: AiTrendPickDTO[] = [];

  for (const row of data.picks || []) {
    const idx = Math.max(0, Math.min(candidates.length - 1, Math.round(row.i)));
    if (usedIdx.has(idx)) continue;
    usedIdx.add(idx);
    const src = candidates[idx];
    picks.push({
      rank: picks.length + 1,
      trendId: src.id,
      headline: src.headline,
      source: src.source,
      url: src.url,
      viralScore: Math.max(1, Math.min(100, Math.round(row.score || 82))),
      hook: (row.hook || src.headline).trim(),
      shortCaption: (row.cap || src.headline).trim(),
      videoAngle: (row.angle || "60s visual explainer + impact breakdown").trim(),
      whyNow: (row.why || "High local relevance").trim(),
    });
    if (picks.length >= 3) break;
  }

  return { picks, modelUsed };
}
