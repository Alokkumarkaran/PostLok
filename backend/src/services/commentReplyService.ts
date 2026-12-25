import { Type } from "@google/genai";
import { generateStructuredJson, isGeminiConfigured } from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { AccountCollection } from "../models/AccountCollection";
import { BrandVoice } from "../models/BrandVoice";
import {
  CommentAutomationConfig,
  DEFAULT_QUICK_TEMPLATES,
  type ICommentAutomationConfig,
  type ICommentKeywordRule,
} from "../models/CommentAutomationConfig";
import {
  CommentItem,
  type CommentIntent,
  type CommentSentiment,
  type CommentSuggestedAction,
  type ICommentItem,
} from "../models/CommentItem";
import { GeneratedPost } from "../models/GeneratedPost";
import { AI_MODELS, type PublishTargetPlatform } from "../shared/constants";
import {
  resolveCollectionCredentials,
  type ResolvedCollectionCredentials,
} from "./collectionService";
import {
  isFacebookConfigured,
  resolvePageTokenAndDiagnose,
} from "./facebookPublisher";
import { isInstagramConfigured } from "./instagramPublisher";
import {
  getYouTubeAccessToken,
  isYouTubeConfigured,
} from "./youtubePublisher";

const GRAPH_API_VERSION = "v26.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;
const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";

declare global {
  var _postLokCommentTimer: ReturnType<typeof setInterval> | undefined;
  var _postLokCommentLocks: Set<string> | undefined;
}

export interface FetchedExternalComment {
  platform: PublishTargetPlatform;
  externalCommentId: string;
  parentExternalCommentId: string;
  externalPostId: string;
  postCaptionPreview: string;
  postUrl: string;
  authorName: string;
  authorId: string;
  authorAvatar: string;
  text: string;
  likeCount: number;
  commentedAt: Date;
  alreadyRepliedByPage: boolean;
  isHidden?: boolean;
}

export interface CommentAiAnalysisResult {
  sentiment: CommentSentiment;
  intent: CommentIntent;
  priority: "high" | "medium" | "low";
  languageDetected: string;
  suggestedReply: string;
  alternateReplies: string[];
  suggestedAction: CommentSuggestedAction;
  confidence: number;
  reason: string;
  matchedRuleId?: string;
  matchedRuleName?: string;
}

// Compact short-key JSON schemas reduce Gemini output tokens by ~45-50%
const COMMENT_COMPACT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    s: { type: Type.STRING },
    i: { type: Type.STRING },
    p: { type: Type.STRING },
    l: { type: Type.STRING },
    r: { type: Type.STRING },
    a: { type: Type.ARRAY, items: { type: Type.STRING } },
    act: { type: Type.STRING },
    c: { type: Type.NUMBER },
    rsn: { type: Type.STRING },
  },
  required: ["s", "i", "p", "l", "r", "act", "c", "rsn"],
};

const COMMENT_BATCH_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          idx: { type: Type.NUMBER },
          s: { type: Type.STRING },
          i: { type: Type.STRING },
          p: { type: Type.STRING },
          l: { type: Type.STRING },
          r: { type: Type.STRING },
          a: { type: Type.ARRAY, items: { type: Type.STRING } },
          act: { type: Type.STRING },
          c: { type: Type.NUMBER },
          rsn: { type: Type.STRING },
        },
        required: ["idx", "s", "i", "p", "l", "r", "act", "c", "rsn"],
      },
    },
  },
  required: ["items"],
};

const SPAM_HEURISTIC_RE =
  /\b(crypto profit|free bitcoin|whatsapp me|t\.me\/|telegram link|join my telegram|earn \d{4,}|dm for promo|make \$\d{3,}|investment double|binary trading)\b/i;

const PRAISE_WORD_RE =
  /^(nice|super|superb|awesome|amazing|great|good|best|wow|cool|op|lit|fire|mast|badhiya|bahut accha|zabardast|shandar|thanks|thank you|thx|dhanyawad|वाह|बढ़िया|शानदार|मस्त|बहुत अच्छा|धन्यवाद|शुक्रिया|सुपर)[!.\s❤️🔥👍👏🙏💯😍✨🎉]*$/i;

const EMOJI_ONLY_RE = /^[\p{Emoji}\p{Extended_Pictographic}\s!?.]+$/u;

const PRAISE_REPLIES_EN = [
  "Thank you so much for watching and supporting! 🙌",
  "Really appreciate the love! More coming soon. ✨",
  "Means a lot — glad you enjoyed this one! ❤️",
];
const PRAISE_REPLIES_HI = [
  "आपके प्यार और सपोर्ट के लिए दिल से धन्यवाद! 🙌",
  "बहुत-बहुत शुक्रिया! ऐसे ही जुड़े रहिए। ✨",
  "दिल से धन्यवाद, अच्छा लगा आपको पसंद आया! 🙏",
];

function tryLocalCommentShortcut(
  text: string,
  config: Pick<
    ICommentAutomationConfig,
    "replyLanguageMode" | "signature" | "maxReplyLengthChars" | "includeEmojis"
  >
): CommentAiAnalysisResult | null {
  const clean = text.trim();
  if (!clean) return null;

  if (SPAM_HEURISTIC_RE.test(clean)) {
    return {
      sentiment: "spam",
      intent: "spam_promo",
      priority: "low",
      languageDetected: "Auto",
      suggestedReply: "",
      alternateReplies: [],
      suggestedAction: "hide",
      confidence: 95,
      reason: "Blocked locally as spam/scam promo (0 AI tokens).",
    };
  }

  if (
    clean.length <= 28 &&
    (EMOJI_ONLY_RE.test(clean) || PRAISE_WORD_RE.test(clean))
  ) {
    const isDevanagari = /[\u0900-\u097F]/.test(clean);
    const useHindi =
      config.replyLanguageMode === "Hindi" ||
      (config.replyLanguageMode === "match_comment" && isDevanagari);
    const pool = useHindi ? PRAISE_REPLIES_HI : PRAISE_REPLIES_EN;
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (!config.includeEmojis) {
      pick = pick.replace(/[\p{Emoji}\p{Extended_Pictographic}]/gu, "").trim();
    }
    return {
      sentiment: "positive",
      intent: "appreciation",
      priority: "low",
      languageDetected: isDevanagari ? "Hindi" : "English",
      suggestedReply: applySignature(
        pick,
        config.signature,
        config.maxReplyLengthChars || 280
      ),
      alternateReplies: pool
        .filter((p) => p !== pick)
        .slice(0, 2)
        .map((p) =>
          config.includeEmojis
            ? p
            : p.replace(/[\p{Emoji}\p{Extended_Pictographic}]/gu, "").trim()
        ),
      suggestedAction: "reply_and_like",
      confidence: 92,
      reason: "Matched fast praise/emoji shortcut (0 AI tokens).",
    };
  }

  return null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getLockSet(): Set<string> {
  if (!global._postLokCommentLocks) {
    global._postLokCommentLocks = new Set<string>();
  }
  return global._postLokCommentLocks;
}

function sanitizeSentiment(raw?: string): CommentSentiment {
  const allowed: CommentSentiment[] = [
    "positive",
    "praise",
    "question",
    "lead",
    "complaint",
    "troll",
    "spam",
    "neutral",
  ];
  const lower = (raw || "").trim().toLowerCase() as CommentSentiment;
  return allowed.includes(lower) ? lower : "neutral";
}

function sanitizeIntent(raw?: string): CommentIntent {
  const allowed: CommentIntent[] = [
    "appreciation",
    "buy_inquiry",
    "collab_inquiry",
    "support",
    "feedback",
    "debate",
    "greeting",
    "spam_promo",
    "abuse",
    "other",
  ];
  const lower = (raw || "").trim().toLowerCase() as CommentIntent;
  return allowed.includes(lower) ? lower : "other";
}

function sanitizeAction(raw?: string): CommentSuggestedAction {
  const allowed: CommentSuggestedAction[] = [
    "reply",
    "reply_and_like",
    "hide",
    "ignore",
    "escalate",
  ];
  const lower = (raw || "").trim().toLowerCase() as CommentSuggestedAction;
  return allowed.includes(lower) ? lower : "reply";
}

function applySignature(text: string, signature?: string, maxLen = 280): string {
  const cleanText = text.trim();
  const cleanSig = (signature || "").trim();
  if (!cleanSig) return cleanText.slice(0, maxLen);
  if (cleanText.includes(cleanSig)) return cleanText.slice(0, maxLen);
  const combined = `${cleanText} ${cleanSig}`;
  return combined.length <= maxLen ? combined : cleanText.slice(0, maxLen);
}

function isWithinQuietHours(cfg: Pick<
  ICommentAutomationConfig,
  "quietHoursEnabled" | "quietHoursStart" | "quietHoursEnd"
>): boolean {
  if (!cfg.quietHoursEnabled) return false;
  const now = new Date();
  const hh = now.getHours();
  const mm = now.getMinutes();
  const curMins = hh * 60 + mm;

  const parse = (str: string) => {
    const [h, m] = (str || "00:00").split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const start = parse(cfg.quietHoursStart);
  const end = parse(cfg.quietHoursEnd);

  if (start === end) return false;
  if (start < end) {
    return curMins >= start && curMins < end;
  }
  // Overnight window (e.g. 23:00 -> 07:00)
  return curMins >= start || curMins < end;
}

export async function getOrCreateCommentConfig(
  collectionId: string
): Promise<ICommentAutomationConfig> {
  await connectToDatabase();
  const doc = await CommentAutomationConfig.findOneAndUpdate(
    { collectionId },
    {
      $setOnInsert: {
        collectionId,
        mode: "manual_approve",
        quickTemplates: DEFAULT_QUICK_TEMPLATES,
      },
    },
    { upsert: true, new: true }
  ).lean();

  return doc as unknown as ICommentAutomationConfig;
}

export function matchKeywordRule(
  text: string,
  platform: PublishTargetPlatform,
  rules?: ICommentKeywordRule[]
): ICommentKeywordRule | null {
  if (!Array.isArray(rules) || rules.length === 0) return null;
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (
      Array.isArray(rule.platforms) &&
      rule.platforms.length > 0 &&
      !rule.platforms.includes(platform)
    ) {
      continue;
    }
    const keywords = (rule.keywords || [])
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (keywords.length === 0) continue;

    const matched =
      rule.matchMode === "exact"
        ? keywords.some((kw) => normalized === kw)
        : keywords.some((kw) => normalized.includes(kw));

    if (matched) return rule;
  }

  return null;
}

export async function analyzeCommentWithGemini(params: {
  collectionId?: string;
  platform: PublishTargetPlatform;
  authorName: string;
  commentText: string;
  postCaption?: string;
  config: Pick<
    ICommentAutomationConfig,
    | "replyLanguageMode"
    | "replyTone"
    | "customSystemPrompt"
    | "maxReplyLengthChars"
    | "includeEmojis"
    | "signature"
    | "keywordRules"
  >;
  customInstruction?: string;
  bypassRules?: boolean;
}): Promise<CommentAiAnalysisResult> {
  // Step 1: Check deterministic Keyword Rules first (0 AI tokens, instant)
  if (!params.bypassRules) {
    const rule = matchKeywordRule(
      params.commentText,
      params.platform,
      params.config.keywordRules
    );
    if (rule) {
      const actionMap: Record<ICommentKeywordRule["action"], CommentSuggestedAction> = {
        reply: "reply",
        hide: "hide",
        skip: "ignore",
        escalate: "escalate",
      };
      const templateText = (rule.replyTemplate || "")
        .replace(/\{author\}/gi, params.authorName || "friend")
        .trim();
      const finalReply =
        rule.action === "reply" && templateText
          ? applySignature(
              templateText,
              params.config.signature,
              params.config.maxReplyLengthChars || 280
            )
          : "";

      return {
        sentiment:
          rule.action === "hide"
            ? "spam"
            : rule.action === "escalate"
              ? "complaint"
              : "neutral",
        intent:
          rule.action === "hide"
            ? "spam_promo"
            : rule.action === "escalate"
              ? "support"
              : "other",
        priority: rule.action === "escalate" ? "high" : "medium",
        languageDetected: "Rule Match",
        suggestedReply: finalReply,
        alternateReplies: [],
        suggestedAction: actionMap[rule.action],
        confidence: 100,
        reason: `Matched keyword rule "${rule.name}".`,
        matchedRuleId: rule.id,
        matchedRuleName: rule.name,
      };
    }
  }

  // Step 2: Zero-token local spam/emoji/praise shortcuts (when not explicitly regenerating)
  if (!params.bypassRules && !params.customInstruction?.trim()) {
    const shortcut = tryLocalCommentShortcut(params.commentText, params.config);
    if (shortcut) return shortcut;
  }

  if (!isGeminiConfigured()) {
    return {
      sentiment: "neutral",
      intent: "other",
      priority: "medium",
      languageDetected: "English",
      suggestedReply: applySignature(
        "Thank you so much for your comment! 🙌",
        params.config.signature,
        params.config.maxReplyLengthChars || 280
      ),
      alternateReplies: [],
      suggestedAction: "escalate",
      confidence: 30,
      reason: "GEMINI_API_KEY missing; escalated for manual review.",
    };
  }

  let brandVoiceLine = "";
  if (params.collectionId && isMongoConfigured()) {
    const voice = await BrandVoice.findOne({
      collectionId: params.collectionId,
      isDefault: true,
    })
      .select("name pageHandle targetAudience toneGuidelines bannedWords")
      .lean();
    if (voice) {
      brandVoiceLine = [
        `Brand: ${voice.pageHandle || voice.name}`,
        voice.targetAudience ? `Audience: ${voice.targetAudience}` : "",
        voice.toneGuidelines ? `Guidelines: ${voice.toneGuidelines}` : "",
        voice.bannedWords?.length
          ? `Never use: ${voice.bannedWords.join(", ")}`
          : "",
      ]
        .filter(Boolean)
        .join(" | ");
    }
  }

  const langRule =
    params.config.replyLanguageMode === "match_comment"
      ? "match comment script"
      : params.config.replyLanguageMode;

  const maxChars = Math.max(60, Math.min(800, params.config.maxReplyLengthChars || 280));
  const systemInstruction = [
    `Community mgr for ${params.platform}. Compact JSON only.`,
    brandVoiceLine,
    `Tone:${params.config.replyTone || "Warm & Friendly"} | Lang:${langRule} | Emojis:${params.config.includeEmojis ? "0-2" : "none"} | Max:${maxChars}c`,
    params.config.customSystemPrompt?.trim()
      ? `Rule:${params.config.customSystemPrompt.trim().slice(0, 220)}`
      : "",
    params.customInstruction?.trim()
      ? `Tweak:${params.customInstruction.trim().slice(0, 160)}`
      : "",
    `Keys: s(positive|praise|question|lead|complaint|troll|spam|neutral) i(appreciation|buy_inquiry|collab_inquiry|support|feedback|debate|greeting|spam_promo|abuse|other) p(high|medium|low) l(lang) r(human reply) a(2 short alts) act(reply|reply_and_like|hide|ignore|escalate) c(0-100) rsn(<=10 words). Hide spam/scams, ignore trolls, escalate serious complaints.`,
  ]
    .filter(Boolean)
    .join(" ");

  const compactPrompt = JSON.stringify({
    u: (params.authorName || "Viewer").slice(0, 40),
    post: (params.postCaption || "").replace(/\s+/g, " ").slice(0, 220),
    cmt: params.commentText.replace(/\s+/g, " ").slice(0, 500),
  });

  const { data } = await generateStructuredJson<{
    s?: string;
    i?: string;
    p?: string;
    l?: string;
    r?: string;
    a?: string[];
    act?: string;
    c?: number;
    rsn?: string;
  }>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.triageStable,
    systemInstruction,
    prompt: compactPrompt,
    responseSchema: COMMENT_COMPACT_SCHEMA,
    temperature: 0.45,
    maxOutputTokens: 280,
    thinkingBudget: 0,
    cacheKey:
      !params.customInstruction?.trim() && !params.bypassRules
        ? `cmt:${params.platform}:${params.config.replyLanguageMode}:${params.config.replyTone}:${params.commentText.trim().toLowerCase()}`
        : undefined,
  });

  const priority = data.p === "high" || data.p === "low" ? data.p : "medium";
  const suggestedAction = sanitizeAction(data.act);
  const rawReply = (data.r || "").trim();
  const suggestedReply =
    suggestedAction === "hide" || suggestedAction === "ignore"
      ? rawReply
      : applySignature(rawReply, params.config.signature, maxChars);

  const alternateReplies = Array.isArray(data.a)
    ? data.a
        .map((r) => String(r || "").trim())
        .filter(Boolean)
        .slice(0, 2)
    : [];

  return {
    sentiment: sanitizeSentiment(data.s),
    intent: sanitizeIntent(data.i),
    priority,
    languageDetected: (data.l || "English").trim(),
    suggestedReply,
    alternateReplies,
    suggestedAction,
    confidence: Math.max(0, Math.min(100, Math.round(Number(data.c ?? 80)))),
    reason: (data.rsn || "Context-aware reply.").trim(),
  };
}

/**
 * Batch analyzes up to 10 comments in ONE Gemini JSON call to save ~80% system-prompt tokens.
 */
export async function analyzeCommentsBatchWithGemini(params: {
  collectionId?: string;
  config: ICommentAutomationConfig;
  items: Array<{
    platform: PublishTargetPlatform;
    authorName: string;
    commentText: string;
    postCaption: string;
  }>;
}): Promise<CommentAiAnalysisResult[]> {
  if (params.items.length === 0) return [];
  if (params.items.length === 1) {
    const one = await analyzeCommentWithGemini({
      collectionId: params.collectionId,
      platform: params.items[0].platform,
      authorName: params.items[0].authorName,
      commentText: params.items[0].commentText,
      postCaption: params.items[0].postCaption,
      config: params.config,
    });
    return [one];
  }

  const results: Array<CommentAiAnalysisResult | null> = new Array(
    params.items.length
  ).fill(null);
  const toBatch: Array<{ idx: number; item: (typeof params.items)[number] }> = [];

  for (let idx = 0; idx < params.items.length; idx += 1) {
    const item = params.items[idx];
    const rule = matchKeywordRule(
      item.commentText,
      item.platform,
      params.config.keywordRules
    );
    if (rule) {
      results[idx] = await analyzeCommentWithGemini({
        collectionId: params.collectionId,
        ...item,
        config: params.config,
      });
      continue;
    }
    const shortcut = tryLocalCommentShortcut(item.commentText, params.config);
    if (shortcut) {
      results[idx] = shortcut;
      continue;
    }
    toBatch.push({ idx, item });
  }

  if (toBatch.length === 0) return results.map((r) => r!);

  if (!isGeminiConfigured()) {
    for (const entry of toBatch) {
      results[entry.idx] = await analyzeCommentWithGemini({
        collectionId: params.collectionId,
        ...entry.item,
        config: params.config,
      });
    }
    return results.map((r) => r!);
  }

  const langRule =
    params.config.replyLanguageMode === "match_comment"
      ? "match comment script"
      : params.config.replyLanguageMode;
  const maxChars = Math.max(60, Math.min(800, params.config.maxReplyLengthChars || 280));

  const compactInput = toBatch.map(({ idx, item }) => ({
    idx,
    pf: item.platform.slice(0, 2),
    u: (item.authorName || "Viewer").slice(0, 30),
    post: item.postCaption.replace(/\s+/g, " ").slice(0, 140),
    cmt: item.commentText.replace(/\s+/g, " ").slice(0, 320),
  }));

  const { data } = await generateStructuredJson<{
    items: Array<{
      idx: number;
      s?: string;
      i?: string;
      p?: string;
      l?: string;
      r?: string;
      a?: string[];
      act?: string;
      c?: number;
      rsn?: string;
    }>;
  }>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.triageStable,
    systemInstruction: `Batch community mgr. Return JSON {items:[...]} for each input idx. Tone:${params.config.replyTone} | Lang:${langRule} | Emojis:${params.config.includeEmojis ? "0-2" : "none"} | Max:${maxChars}c. Keys: idx,s,i,p,l,r,a(2 alts),act(reply|reply_and_like|hide|ignore|escalate),c(0-100),rsn(<=8 words). Hide spam, ignore trolls, escalate serious complaints.`,
    prompt: JSON.stringify(compactInput),
    responseSchema: COMMENT_BATCH_SCHEMA,
    temperature: 0.4,
    maxOutputTokens: Math.min(2000, 190 * toBatch.length),
    thinkingBudget: 0,
  });

  const byIdx = new Map((data.items || []).map((row) => [row.idx, row]));
  for (const { idx } of toBatch) {
    const row = byIdx.get(idx);
    if (!row) {
      results[idx] = {
        sentiment: "neutral",
        intent: "other",
        priority: "medium",
        languageDetected: "English",
        suggestedReply: "",
        alternateReplies: [],
        suggestedAction: "escalate",
        confidence: 40,
        reason: "Batch item omitted; escalated for manual check.",
      };
      continue;
    }
    const act = sanitizeAction(row.act);
    const rawR = (row.r || "").trim();
    results[idx] = {
      sentiment: sanitizeSentiment(row.s),
      intent: sanitizeIntent(row.i),
      priority: row.p === "high" || row.p === "low" ? row.p : "medium",
      languageDetected: (row.l || "English").trim(),
      suggestedReply:
        act === "hide" || act === "ignore"
          ? rawR
          : applySignature(rawR, params.config.signature, maxChars),
      alternateReplies: Array.isArray(row.a)
        ? row.a.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 2)
        : [],
      suggestedAction: act,
      confidence: Math.max(0, Math.min(100, Math.round(Number(row.c ?? 75)))),
      reason: (row.rsn || "Batch analyzed.").trim(),
    };
  }

  return results.map((r) => r!);
}

// ───────────────────── Platform Fetchers ─────────────────────

async function getFbEffectivePageToken(creds: ResolvedCollectionCredentials) {
  const pageId = creds.facebook.pageId?.trim();
  const rawToken = creds.facebook.pageAccessToken?.trim();
  if (!pageId || !rawToken) return null;
  const resolved = await resolvePageTokenAndDiagnose(pageId, rawToken);
  return { pageId, token: resolved.effectiveToken };
}

async function resolveIgAccountAndToken(creds: ResolvedCollectionCredentials) {
  const igId = creds.instagram.accountId?.trim();
  const igToken = creds.instagram.accessToken?.trim();
  const fbPageId = creds.facebook.pageId?.trim();
  const fbRawToken = creds.facebook.pageAccessToken?.trim();

  let token = igToken || "";
  if (!token && fbPageId && fbRawToken) {
    try {
      const resolved = await resolvePageTokenAndDiagnose(fbPageId, fbRawToken);
      token = resolved.effectiveToken;
    } catch {
      token = fbRawToken;
    }
  }
  if (!token) return null;

  if (igId) {
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(igId)}?fields=id,username&access_token=${encodeURIComponent(token)}`
    );
    const data = (await res.json()) as { id?: string; username?: string; error?: unknown };
    if (!data.error) {
      return { igAccountId: data.id || igId, username: data.username || "", token };
    }
  }

  if (!fbPageId) return null;
  const pageRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}?fields=instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`
  );
  const pageData = (await pageRes.json()) as {
    instagram_business_account?: { id?: string; username?: string };
  };
  const linked = pageData.instagram_business_account;
  if (!linked?.id) return null;
  return {
    igAccountId: linked.id,
    username: linked.username || "",
    token,
  };
}

export async function fetchFacebookComments(
  creds: ResolvedCollectionCredentials
): Promise<FetchedExternalComment[]> {
  const auth = await getFbEffectivePageToken(creds);
  if (!auth) return [];

  const fields =
    "id,message,permalink_url,comments.limit(25).order(reverse_chronological){id,message,from,created_time,like_count,is_hidden,parent,comments.limit(5){from}}";
  const url = `${GRAPH_BASE}/${encodeURIComponent(auth.pageId)}/published_posts?fields=${encodeURIComponent(
    fields
  )}&limit=10&access_token=${encodeURIComponent(auth.token)}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const data = (await res.json()) as {
    data?: Array<{
      id?: string;
      message?: string;
      permalink_url?: string;
      comments?: {
        data?: Array<{
          id?: string;
          message?: string;
          from?: { id?: string; name?: string };
          created_time?: string;
          like_count?: number;
          is_hidden?: boolean;
          parent?: { id?: string };
          comments?: { data?: Array<{ from?: { id?: string } }> };
        }>;
      };
    }>;
    error?: { message?: string };
  };

  if (!res.ok || data.error) {
    throw new Error(
      data.error?.message || `Facebook comments fetch failed (${res.status}).`
    );
  }

  const out: FetchedExternalComment[] = [];
  for (const post of data.data || []) {
    for (const c of post.comments?.data || []) {
      if (!c.id || !c.message?.trim()) continue;
      if (c.from?.id === auth.pageId) continue; // Skip our own Page comments
      const alreadyReplied = Boolean(
        c.comments?.data?.some((r) => r.from?.id === auth.pageId)
      );
      out.push({
        platform: "facebook",
        externalCommentId: c.id,
        parentExternalCommentId: c.parent?.id || "",
        externalPostId: post.id || "",
        postCaptionPreview: (post.message || "").slice(0, 260),
        postUrl: post.permalink_url || (post.id ? `https://www.facebook.com/${post.id}` : ""),
        authorName: c.from?.name || "Facebook User",
        authorId: c.from?.id || "",
        authorAvatar: "",
        text: c.message.trim(),
        likeCount: c.like_count || 0,
        commentedAt: c.created_time ? new Date(c.created_time) : new Date(),
        alreadyRepliedByPage: alreadyReplied,
        isHidden: Boolean(c.is_hidden),
      });
    }
  }
  return out;
}

export async function fetchInstagramComments(
  creds: ResolvedCollectionCredentials
): Promise<FetchedExternalComment[]> {
  const auth = await resolveIgAccountAndToken(creds);
  if (!auth) return [];

  const fields =
    "id,caption,permalink,comments.limit(25){id,text,username,timestamp,like_count,hidden,replies.limit(5){username}}";
  const url = `${GRAPH_BASE}/${encodeURIComponent(auth.igAccountId)}/media?fields=${encodeURIComponent(
    fields
  )}&limit=10&access_token=${encodeURIComponent(auth.token)}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const data = (await res.json()) as {
    data?: Array<{
      id?: string;
      caption?: string;
      permalink?: string;
      comments?: {
        data?: Array<{
          id?: string;
          text?: string;
          username?: string;
          timestamp?: string;
          like_count?: number;
          hidden?: boolean;
          replies?: { data?: Array<{ username?: string }> };
        }>;
      };
    }>;
    error?: { message?: string };
  };

  if (!res.ok || data.error) {
    throw new Error(
      data.error?.message || `Instagram comments fetch failed (${res.status}).`
    );
  }

  const out: FetchedExternalComment[] = [];
  for (const media of data.data || []) {
    for (const c of media.comments?.data || []) {
      if (!c.id || !c.text?.trim()) continue;
      if (auth.username && c.username === auth.username) continue;
      const alreadyReplied = Boolean(
        auth.username &&
          c.replies?.data?.some((r) => r.username === auth.username)
      );
      out.push({
        platform: "instagram",
        externalCommentId: c.id,
        parentExternalCommentId: "",
        externalPostId: media.id || "",
        postCaptionPreview: (media.caption || "").slice(0, 260),
        postUrl: media.permalink || "",
        authorName: c.username ? `@${c.username}` : "Instagram User",
        authorId: c.username || "",
        authorAvatar: "",
        text: c.text.trim(),
        likeCount: c.like_count || 0,
        commentedAt: c.timestamp ? new Date(c.timestamp) : new Date(),
        alreadyRepliedByPage: alreadyReplied,
        isHidden: Boolean(c.hidden),
      });
    }
  }
  return out;
}

export async function fetchYouTubeComments(
  creds: ResolvedCollectionCredentials
): Promise<FetchedExternalComment[]> {
  if (!isYouTubeConfigured(creds.youtube).configured) return [];
  const accessToken = await getYouTubeAccessToken(creds.youtube);

  const chRes = await fetch(`${YOUTUBE_API_BASE}/channels?part=id&mine=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const chData = (await chRes.json()) as {
    items?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  const channelId = chData.items?.[0]?.id;
  if (!channelId) return [];

  const threadsRes = await fetch(
    `${YOUTUBE_API_BASE}/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(
      channelId
    )}&maxResults=40&order=time`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const threadsData = (await threadsRes.json()) as {
    items?: Array<{
      id?: string;
      snippet?: {
        videoId?: string;
        topLevelComment?: {
          id?: string;
          snippet?: {
            textOriginal?: string;
            textDisplay?: string;
            authorDisplayName?: string;
            authorProfileImageUrl?: string;
            authorChannelId?: { value?: string };
            likeCount?: number;
            publishedAt?: string;
          };
        };
      };
      replies?: {
        comments?: Array<{
          snippet?: { authorChannelId?: { value?: string } };
        }>;
      };
    }>;
    error?: { message?: string };
  };

  if (!threadsRes.ok || threadsData.error) {
    throw new Error(
      threadsData.error?.message ||
        `YouTube comments fetch failed (${threadsRes.status}).`
    );
  }

  const out: FetchedExternalComment[] = [];
  for (const item of threadsData.items || []) {
    const top = item.snippet?.topLevelComment;
    const sn = top?.snippet;
    if (!top?.id || !(sn?.textOriginal || sn?.textDisplay)?.trim()) continue;
    if (sn?.authorChannelId?.value === channelId) continue;

    const alreadyReplied = Boolean(
      item.replies?.comments?.some(
        (r) => r.snippet?.authorChannelId?.value === channelId
      )
    );
    const vidId = item.snippet?.videoId || "";
    out.push({
      platform: "youtube",
      externalCommentId: top.id,
      parentExternalCommentId: "",
      externalPostId: vidId,
      postCaptionPreview: vidId ? `YouTube video (${vidId})` : "YouTube Short",
      postUrl: vidId ? `https://youtube.com/watch?v=${vidId}` : "",
      authorName: sn?.authorDisplayName || "YouTube Viewer",
      authorId: sn?.authorChannelId?.value || "",
      authorAvatar: sn?.authorProfileImageUrl || "",
      text: (sn?.textOriginal || sn?.textDisplay || "").trim(),
      likeCount: sn?.likeCount || 0,
      commentedAt: sn?.publishedAt ? new Date(sn.publishedAt) : new Date(),
      alreadyRepliedByPage: alreadyReplied,
    });
  }
  return out;
}

// ───────────────────── Platform Actions ─────────────────────

export async function postReplyToPlatform(params: {
  platform: PublishTargetPlatform;
  externalCommentId: string;
  replyText: string;
  creds: ResolvedCollectionCredentials;
}): Promise<{ externalReplyId: string }> {
  const cleanReply = params.replyText.trim();
  if (!cleanReply) {
    throw new Error("Reply text cannot be empty.");
  }

  if (params.platform === "facebook") {
    const auth = await getFbEffectivePageToken(params.creds);
    if (!auth) throw new Error("Facebook credentials missing for this collection.");
    const body = new URLSearchParams({
      message: cleanReply,
      access_token: auth.token,
    });
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }
    );
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || "Failed to post Facebook reply.");
    }
    return { externalReplyId: data.id || `fb-rep-${Date.now()}` };
  }

  if (params.platform === "instagram") {
    const auth = await resolveIgAccountAndToken(params.creds);
    if (!auth) throw new Error("Instagram credentials missing for this collection.");
    const body = new URLSearchParams({
      message: cleanReply,
      access_token: auth.token,
    });
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}/replies`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }
    );
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || "Failed to post Instagram reply.");
    }
    return { externalReplyId: data.id || `ig-rep-${Date.now()}` };
  }

  // YouTube
  const accessToken = await getYouTubeAccessToken(params.creds.youtube);
  const res = await fetch(`${YOUTUBE_API_BASE}/comments?part=snippet`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      snippet: {
        parentId: params.externalCommentId,
        textOriginal: cleanReply,
      },
    }),
  });
  const data = (await res.json()) as { id?: string; error?: { message?: string } };
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || "Failed to post YouTube reply.");
  }
  return { externalReplyId: data.id || `yt-rep-${Date.now()}` };
}

export async function likeFacebookComment(
  externalCommentId: string,
  creds: ResolvedCollectionCredentials
): Promise<boolean> {
  const auth = await getFbEffectivePageToken(creds);
  if (!auth) throw new Error("Facebook credentials missing.");
  const body = new URLSearchParams({ access_token: auth.token });
  const res = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(externalCommentId)}/likes`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || "Could not like Facebook comment.");
  }
  return true;
}

export async function setCommentHiddenOnPlatform(params: {
  platform: PublishTargetPlatform;
  externalCommentId: string;
  hidden: boolean;
  creds: ResolvedCollectionCredentials;
}): Promise<boolean> {
  if (params.platform === "facebook") {
    const auth = await getFbEffectivePageToken(params.creds);
    if (!auth) throw new Error("Facebook credentials missing.");
    const body = new URLSearchParams({
      is_hidden: String(params.hidden),
      access_token: auth.token,
    });
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || "Could not update Facebook comment visibility.");
    }
    return true;
  }

  if (params.platform === "instagram") {
    const auth = await resolveIgAccountAndToken(params.creds);
    if (!auth) throw new Error("Instagram credentials missing.");
    const body = new URLSearchParams({
      hide: String(params.hidden),
      access_token: auth.token,
    });
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || "Could not update Instagram comment visibility.");
    }
    return true;
  }

  throw new Error("YouTube API does not support hiding/unhiding comments from this panel.");
}

export async function deleteCommentOnPlatform(params: {
  platform: PublishTargetPlatform;
  externalCommentId: string;
  creds: ResolvedCollectionCredentials;
}): Promise<boolean> {
  if (params.platform === "facebook") {
    const auth = await getFbEffectivePageToken(params.creds);
    if (!auth) throw new Error("Facebook credentials missing.");
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}?access_token=${encodeURIComponent(
        auth.token
      )}`,
      { method: "DELETE" }
    );
    if (!res.ok) throw new Error("Could not delete Facebook comment.");
    return true;
  }

  if (params.platform === "instagram") {
    const auth = await resolveIgAccountAndToken(params.creds);
    if (!auth) throw new Error("Instagram credentials missing.");
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(params.externalCommentId)}?access_token=${encodeURIComponent(
        auth.token
      )}`,
      { method: "DELETE" }
    );
    if (!res.ok) throw new Error("Could not delete Instagram comment.");
    return true;
  }

  const accessToken = await getYouTubeAccessToken(params.creds.youtube);
  const res = await fetch(
    `${YOUTUBE_API_BASE}/comments?id=${encodeURIComponent(params.externalCommentId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) throw new Error("Could not delete YouTube comment.");
  return true;
}

// ───────────────────── Sync & Auto-Reply Engine ─────────────────────

function shouldAutoReplyForScenario(
  sentiment: CommentSentiment,
  cfg: ICommentAutomationConfig
): boolean {
  if (sentiment === "spam") return false;
  if (sentiment === "troll") return false;
  if (sentiment === "complaint") return Boolean(cfg.autoReplyComplaints);
  if (sentiment === "question") return Boolean(cfg.autoReplyQuestions);
  if (sentiment === "lead") return Boolean(cfg.autoReplyLeads);
  return Boolean(cfg.autoReplyPositive);
}

export async function syncAndProcessCollectionComments(
  collectionId: string,
  options?: { trigger?: "manual" | "auto" }
): Promise<{
  fetched: number;
  newComments: number;
  autoReplied: number;
  hidden: number;
  escalated: number;
  errors: string[];
  summary: string;
}> {
  await connectToDatabase();
  const locks = getLockSet();
  if (locks.has(collectionId)) {
    return {
      fetched: 0,
      newComments: 0,
      autoReplied: 0,
      hidden: 0,
      escalated: 0,
      errors: [],
      summary: "Sync already in progress for this collection.",
    };
  }
  locks.add(collectionId);

  const errors: string[] = [];
  let fetched = 0;
  let newComments = 0;
  let autoReplied = 0;
  let hidden = 0;
  let escalated = 0;

  try {
    const cfg = await getOrCreateCommentConfig(collectionId);
    await CommentAutomationConfig.findOneAndUpdate(
      { collectionId },
      { $set: { isSyncing: true } }
    );

    const creds = await resolveCollectionCredentials(collectionId);

    // Fetch comments from enabled & configured platforms in parallel
    const fetchTasks: Promise<FetchedExternalComment[]>[] = [];
    if (
      cfg.enabledPlatforms.facebook &&
      isFacebookConfigured(creds.facebook).configured
    ) {
      fetchTasks.push(
        fetchFacebookComments(creds).catch((e) => {
          errors.push(`FB: ${e instanceof Error ? e.message : "fetch error"}`);
          return [];
        })
      );
    }
    if (
      cfg.enabledPlatforms.instagram &&
      isInstagramConfigured(creds.instagram).configured
    ) {
      fetchTasks.push(
        fetchInstagramComments(creds).catch((e) => {
          errors.push(`IG: ${e instanceof Error ? e.message : "fetch error"}`);
          return [];
        })
      );
    }
    if (
      cfg.enabledPlatforms.youtube &&
      isYouTubeConfigured(creds.youtube).configured
    ) {
      fetchTasks.push(
        fetchYouTubeComments(creds).catch((e) => {
          errors.push(`YT: ${e instanceof Error ? e.message : "fetch error"}`);
          return [];
        })
      );
    }

    const batches = await Promise.all(fetchTasks);
    const allExternal = batches.flat();
    fetched = allExternal.length;

    // Rate-limit awareness: check replies sent in the past hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentAutoCount = await CommentItem.countDocuments({
      collectionId,
      status: { $in: ["auto_replied", "replied"] },
      repliedAt: { $gte: oneHourAgo },
    });
    let remainingHourly = Math.max(
      0,
      (cfg.maxRepliesPerHour || 40) - recentAutoCount
    );
    let remainingRun = cfg.maxAutoRepliesPerRun || 10;
    const inQuietHours = isWithinQuietHours(cfg);

    // Collect all unseen external comments first so we can analyze them in compact JSON batches
    const toAnalyze: Array<{
      item: FetchedExternalComment;
      matchedPostId: unknown;
      captionContext: string;
    }> = [];

    for (const item of allExternal) {
      const exists = await CommentItem.findOne({
        collectionId,
        platform: item.platform,
        externalCommentId: item.externalCommentId,
      })
        .select("_id")
        .lean();
      if (exists) continue;

      newComments += 1;

      if (item.alreadyRepliedByPage) {
        await CommentItem.create({
          collectionId,
          platform: item.platform,
          externalPostId: item.externalPostId,
          postCaptionPreview: item.postCaptionPreview,
          postUrl: item.postUrl,
          externalCommentId: item.externalCommentId,
          parentExternalCommentId: item.parentExternalCommentId,
          authorName: item.authorName,
          authorId: item.authorId,
          authorAvatar: item.authorAvatar,
          text: item.text,
          likeCount: item.likeCount,
          commentedAt: item.commentedAt,
          status: "replied",
          isHidden: Boolean(item.isHidden),
          internalNote: "Already replied natively on platform.",
        });
        continue;
      }

      const matchedPost = item.externalPostId
        ? await GeneratedPost.findOne({
            collectionId,
            $or: [
              { publishedPlatformPostId: item.externalPostId },
              { [`publishResults.${item.platform}.platformPostId`]: item.externalPostId },
            ],
          })
            .select("_id hookLine postBody")
            .lean()
        : null;

      const captionContext = matchedPost
        ? `${matchedPost.hookLine}\n${matchedPost.postBody}`
        : item.postCaptionPreview;

      toAnalyze.push({
        item,
        matchedPostId: matchedPost?._id || null,
        captionContext,
      });
    }

    // Batch-analyze up to 8 comments per single Gemini JSON request (~80% fewer system tokens)
    const BATCH_SIZE = 8;
    const analyzedPairs: Array<{
      entry: (typeof toAnalyze)[number];
      analysis: CommentAiAnalysisResult;
    }> = [];

    for (let i = 0; i < toAnalyze.length; i += BATCH_SIZE) {
      const slice = toAnalyze.slice(i, i + BATCH_SIZE);
      const analyses = await analyzeCommentsBatchWithGemini({
        collectionId,
        config: cfg,
        items: slice.map((e) => ({
          platform: e.item.platform,
          authorName: e.item.authorName,
          commentText: e.item.text,
          postCaption: e.captionContext,
        })),
      });
      for (let j = 0; j < slice.length; j += 1) {
        analyzedPairs.push({ entry: slice[j], analysis: analyses[j] });
      }
    }

    for (const { entry, analysis } of analyzedPairs) {
      const { item, matchedPostId, captionContext } = entry;

      if (analysis.matchedRuleId) {
        await CommentAutomationConfig.updateOne(
          { collectionId, "keywordRules.id": analysis.matchedRuleId },
          { $inc: { "keywordRules.$.hitsCount": 1 } }
        ).catch(() => {});
      }

      const savedDoc = await CommentItem.create({
        collectionId,
        platform: item.platform,
        postId: matchedPostId,
        externalPostId: item.externalPostId,
        postCaptionPreview: captionContext.slice(0, 260),
        postUrl: item.postUrl,
        externalCommentId: item.externalCommentId,
        parentExternalCommentId: item.parentExternalCommentId,
        authorName: item.authorName,
        authorId: item.authorId,
        authorAvatar: item.authorAvatar,
        text: item.text,
        likeCount: item.likeCount,
        commentedAt: item.commentedAt,
        sentiment: analysis.sentiment,
        intent: analysis.intent,
        priority: analysis.priority,
        languageDetected: analysis.languageDetected,
        aiSuggestedReply: analysis.suggestedReply,
        aiAlternateReplies: analysis.alternateReplies,
        aiSuggestedAction: analysis.suggestedAction,
        aiConfidence: analysis.confidence,
        aiReason: analysis.reason,
        matchedRuleId: analysis.matchedRuleId || "",
        matchedRuleName: analysis.matchedRuleName || "",
        status:
          analysis.suggestedAction === "escalate" ? "escalated" : "pending",
        isHidden: Boolean(item.isHidden),
      });

      if (savedDoc.status === "escalated") escalated += 1;

      // Execute automatic actions only when mode === "auto" and outside quiet hours
      if (cfg.mode !== "auto" || inQuietHours) continue;

      try {
        // Spam / Hide rule
        if (
          (analysis.suggestedAction === "hide" ||
            (analysis.sentiment === "spam" && cfg.autoHideSpam) ||
            (analysis.sentiment === "troll" && cfg.autoHideTrolls)) &&
          (item.platform === "facebook" || item.platform === "instagram")
        ) {
          await setCommentHiddenOnPlatform({
            platform: item.platform,
            externalCommentId: item.externalCommentId,
            hidden: true,
            creds,
          });
          savedDoc.status = "hidden";
          savedDoc.isHidden = true;
          savedDoc.replyModeUsed = analysis.matchedRuleId ? "rule" : "auto";
          await savedDoc.save();
          hidden += 1;
          continue;
        }

        // Ignore trolls
        if (
          analysis.suggestedAction === "ignore" ||
          (analysis.sentiment === "troll" && cfg.autoIgnoreTrolls)
        ) {
          savedDoc.status = "skipped";
          savedDoc.replyModeUsed = analysis.matchedRuleId ? "rule" : "auto";
          await savedDoc.save();
          continue;
        }

        // Escalate low-confidence or sensitive complaints
        if (
          analysis.suggestedAction === "escalate" ||
          (!analysis.matchedRuleId &&
            analysis.confidence < (cfg.minConfidenceForAuto || 70)) ||
          (!analysis.matchedRuleId &&
            !shouldAutoReplyForScenario(analysis.sentiment, cfg))
        ) {
          savedDoc.status = "escalated";
          await savedDoc.save();
          escalated += 1;
          continue;
        }

        // Auto-reply when within caps
        if (
          analysis.suggestedReply &&
          remainingRun > 0 &&
          remainingHourly > 0
        ) {
          const minDelay = Math.max(0, cfg.delaySecondsMin || 0) * 1000;
          const maxDelay = Math.max(minDelay, (cfg.delaySecondsMax || 3) * 1000);
          if (maxDelay > 0 && autoReplied > 0) {
            await sleep(minDelay + Math.random() * (maxDelay - minDelay));
          }

          if (
            cfg.autoLikePositive &&
            item.platform === "facebook" &&
            (analysis.sentiment === "positive" || analysis.sentiment === "praise")
          ) {
            await likeFacebookComment(item.externalCommentId, creds).catch(
              () => false
            );
            savedDoc.likedByPage = true;
          }

          const sent = await postReplyToPlatform({
            platform: item.platform,
            externalCommentId: item.externalCommentId,
            replyText: analysis.suggestedReply,
            creds,
          });
          savedDoc.status = "auto_replied";
          savedDoc.replyModeUsed = analysis.matchedRuleId ? "rule" : "auto";
          savedDoc.finalReplyText = analysis.suggestedReply;
          savedDoc.externalReplyId = sent.externalReplyId;
          savedDoc.repliedAt = new Date();
          savedDoc.errorMessage = "";
          await savedDoc.save();

          autoReplied += 1;
          remainingRun -= 1;
          remainingHourly -= 1;
        }
      } catch (actErr) {
        savedDoc.status = "failed";
        savedDoc.errorMessage =
          actErr instanceof Error ? actErr.message : "Auto-reply failed";
        await savedDoc.save();
        errors.push(`${item.platform.toUpperCase()}: ${savedDoc.errorMessage}`);
      }
    }

    const summary = `${options?.trigger === "auto" ? "Auto" : "Sync"}: ${fetched} fetched · ${newComments} new · ${autoReplied} auto-replied · ${hidden} hidden · ${escalated} escalated${inQuietHours && cfg.mode === "auto" ? " (Quiet hours active)" : ""}`;
    const finishedAt = new Date();
    const nextSyncAt =
      cfg.mode !== "off"
        ? new Date(
            finishedAt.getTime() + Math.max(2, cfg.pollIntervalMinutes || 10) * 60 * 1000
          )
        : null;

    await CommentAutomationConfig.findOneAndUpdate(
      { collectionId },
      {
        $set: {
          isSyncing: false,
          lastSyncedAt: finishedAt,
          lastSyncSummary: summary,
          nextSyncAt,
        },
      }
    );

    return {
      fetched,
      newComments,
      autoReplied,
      hidden,
      escalated,
      errors,
      summary,
    };
  } finally {
    locks.delete(collectionId);
  }
}

export async function checkAndRunDueCommentSyncs(): Promise<void> {
  if (!isMongoConfigured() || !isGeminiConfigured()) return;
  try {
    await connectToDatabase();
    const now = new Date();
    const activeConfigs = await CommentAutomationConfig.find({
      mode: { $in: ["manual_approve", "auto"] },
      isSyncing: false,
      $or: [{ nextSyncAt: { $lte: now } }, { nextSyncAt: null }],
    })
      .select("collectionId")
      .lean();

    for (const cfg of activeConfigs) {
      const colId = String(cfg.collectionId);
      const exists = await AccountCollection.findById(colId)
        .select("_id")
        .lean();
      if (!exists) continue;
      await syncAndProcessCollectionComments(colId, { trigger: "auto" }).catch(
        () => {}
      );
    }
  } catch {
    // non-fatal background tick
  }
}

export function ensureCommentSchedulerRunning() {
  if (global._postLokCommentTimer) return;
  global._postLokCommentTimer = setInterval(() => {
    void checkAndRunDueCommentSyncs();
  }, 60_000);
}

export function stopCommentScheduler() {
  if (global._postLokCommentTimer) {
    clearInterval(global._postLokCommentTimer);
    global._postLokCommentTimer = undefined;
  }
}

export type CommentItemPlain = ICommentItem;
