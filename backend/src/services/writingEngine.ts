import { Type } from "@google/genai";
import {
  AI_MODELS,
  AI_SLOP_BLACKLIST,
  AUDIO_MOOD_OPTIONS,
  FACEBOOK_FOLD_CHAR_LIMIT,
  LENGTH_PRESETS,
  MAX_VIDEO_SCENE_COUNT,
  MIN_VIDEO_SCENE_COUNT,
  VIDEO_MOTION_STYLES,
  type AspectRatio,
  type ContentLanguage,
  type ImageStyle,
  type LengthPreset,
  type SocialPlatform,
  type VideoMotionStyle,
} from "../shared/constants";
import {
  buildInstagramFormat,
  buildYouTubeFormat,
} from "../shared/platformFormatter";
import { generateStructuredJson } from "../ai/genai";
import { computePostMetrics, findBlacklistedPhrases } from "../utils/readability";
import type {
  PostAnalyticsDTO,
  RefineAction,
  VideoPlanDTO,
  VideoSceneDTO,
} from "../shared/types";
import {
  buildHistoryGuardPromptBlock,
  fetchRecentPostHistory,
  pickFramework,
} from "./varietyEngine";

export interface BrandVoiceContext {
  name?: string;
  pageHandle?: string;
  targetAudience?: string;
  toneGuidelines?: string;
  bannedWords?: string[];
}

export interface GeneratedPostPayload {
  frameworkUsed: string;
  openingPattern: string;
  hookLine: string;
  postBody: string;
  engagementCta: string;
  hashtags: string[];
  keywordsUsed: string[];
  alternateHooks: string[];
  imagePrompt: string;
  videoPlan: VideoPlanDTO;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubeTags: string[];
  instagramHashtags: string[];
  analytics: PostAnalyticsDTO;
  modelUsed: string;
}

interface RawGeminiSceneJson {
  sceneNumber?: number;
  imagePrompt?: string;
  motionCue?: string;
  caption?: string;
  highlightWord?: string;
  voiceoverLine?: string;
}

interface RawGeminiPostJson {
  openingPattern: string;
  hookLine: string;
  postBody: string;
  engagementCta: string;
  hashtags: string[];
  keywordsUsed: string[];
  alternateHooks: string[];
  imagePrompt: string;
  videoPrompt?: string;
  videoMotionStyle?: string;
  videoHookOverlay?: string;
  videoCaptions?: string[];
  videoAccentColor?: string;
  narrationScript?: string;
  audioMood?: string;
  videoScenes?: RawGeminiSceneJson[];
  youtubeTitle?: string;
  youtubeTags?: string[];
  instagramHashtags?: string[];
  whyItWorks: string;
}

const VIDEO_SCENE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sceneNumber: { type: Type.NUMBER },
    imagePrompt: { type: Type.STRING },
    motionCue: { type: Type.STRING },
    caption: { type: Type.STRING },
    highlightWord: { type: Type.STRING },
    voiceoverLine: { type: Type.STRING },
  },
  propertyOrdering: [
    "sceneNumber",
    "imagePrompt",
    "motionCue",
    "caption",
    "highlightWord",
    "voiceoverLine",
  ],
  required: [
    "sceneNumber",
    "imagePrompt",
    "motionCue",
    "caption",
    "highlightWord",
    "voiceoverLine",
  ],
};

const POST_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    openingPattern: { type: Type.STRING },
    hookLine: { type: Type.STRING },
    postBody: { type: Type.STRING },
    engagementCta: { type: Type.STRING },
    hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    keywordsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
    alternateHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
    imagePrompt: { type: Type.STRING },
    videoPrompt: { type: Type.STRING },
    videoMotionStyle: {
      type: Type.STRING,
      enum: [...VIDEO_MOTION_STYLES],
    },
    videoHookOverlay: { type: Type.STRING },
    videoAccentColor: { type: Type.STRING },
    audioMood: {
      type: Type.STRING,
      enum: [...AUDIO_MOOD_OPTIONS],
    },
    videoScenes: { type: Type.ARRAY, items: VIDEO_SCENE_SCHEMA },
    youtubeTitle: { type: Type.STRING },
    youtubeTags: { type: Type.ARRAY, items: { type: Type.STRING } },
    instagramHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    whyItWorks: { type: Type.STRING },
  },
  propertyOrdering: [
    "openingPattern",
    "hookLine",
    "postBody",
    "engagementCta",
    "alternateHooks",
    "keywordsUsed",
    "hashtags",
    "imagePrompt",
    "videoPrompt",
    "videoMotionStyle",
    "videoHookOverlay",
    "videoAccentColor",
    "audioMood",
    "videoScenes",
    "youtubeTitle",
    "youtubeTags",
    "instagramHashtags",
    "whyItWorks",
  ],
  required: [
    "openingPattern",
    "hookLine",
    "postBody",
    "engagementCta",
    "hashtags",
    "keywordsUsed",
    "alternateHooks",
    "imagePrompt",
    "videoPrompt",
    "videoMotionStyle",
    "videoHookOverlay",
    "videoAccentColor",
    "audioMood",
    "videoScenes",
    "youtubeTitle",
    "youtubeTags",
    "instagramHashtags",
    "whyItWorks",
  ],
};

const HINDI_STOPWORDS = new Set([
  "है",
  "हैं",
  "था",
  "थे",
  "थी",
  "का",
  "की",
  "के",
  "को",
  "में",
  "से",
  "पर",
  "और",
  "या",
  "यह",
  "वह",
  "जो",
  "कि",
  "तो",
  "भी",
  "ही",
  "एक",
  "इस",
  "उस",
  "कर",
  "रहा",
  "रही",
  "हो",
  "गया",
  "गई",
]);

const ENGLISH_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "to",
  "of",
  "in",
  "on",
  "at",
  "for",
  "and",
  "or",
  "but",
  "this",
  "that",
  "with",
  "you",
  "your",
  "it",
]);

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function pickPowerHighlightWord(
  text: string,
  language?: ContentLanguage
): string {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.,!?।"'`~:;()]/g, ""))
    .filter(Boolean);
  if (words.length === 0) return "";

  const candidates = words.filter((w) => {
    const low = w.toLowerCase();
    if (language === "Hindi") {
      return hasDevanagari(w) && !HINDI_STOPWORDS.has(w) && w.length >= 2;
    }
    return !ENGLISH_STOPWORDS.has(low) && low.length >= 3;
  });

  const pool = candidates.length > 0 ? candidates : words;
  return pool.reduce((best, cur) => (cur.length > best.length ? cur : best), pool[0]);
}

function normalizeVideoPlan(raw: {
  videoPrompt?: string;
  videoMotionStyle?: string;
  videoHookOverlay?: string;
  videoCaptions?: string[];
  videoAccentColor?: string;
  narrationScript?: string;
  audioMood?: string;
  videoScenes?: RawGeminiSceneJson[];
  hookLine: string;
  engagementCta?: string;
  imagePrompt: string;
  language?: ContentLanguage;
}): VideoPlanDTO {
  const isHindi = raw.language === "Hindi";
  const matchedStyle = VIDEO_MOTION_STYLES.find(
    (s) => s.toLowerCase() === (raw.videoMotionStyle || "").trim().toLowerCase()
  );
  const accent = /^#[0-9a-f]{6}$/i.test((raw.videoAccentColor || "").trim())
    ? (raw.videoAccentColor || "").trim()
    : "#f59e0b";

  const midFallbackCap = isHindi ? "अंत तक ज़रूर देखें..." : "Watch till the end...";
  const ctaFallbackCap = isHindi ? "अपनी राय कमेंट में लिखें" : "Share your thoughts below";
  const genericFallbackCap = isHindi ? "इसे ध्यान से समझें" : "Watch this carefully";

  const captions = (raw.videoCaptions || [])
    .map((c) => c.trim())
    .filter((c) => Boolean(c) && (!isHindi || hasDevanagari(c)))
    .slice(0, MAX_VIDEO_SCENE_COUNT);

  while (captions.length < 3) {
    captions.push(
      captions.length === 0
        ? raw.hookLine.slice(0, 52)
        : captions.length === 1
          ? midFallbackCap
          : raw.engagementCta?.slice(0, 52) || ctaFallbackCap
    );
  }

  const fallbackFramings = [
    "Extreme close-up dramatic opening shot, shallow depth of field, moody rim light",
    "Wide environmental storytelling shot showing authentic everyday human tension",
    "Minimalist studio conceptual visual metaphor on rich matte background with light beams",
    "Candid over-the-shoulder action shot capturing breakthrough work and warm glow",
    "Dramatic low-angle architectural silhouette with bold contrasting rim highlights",
    "Overhead editorial flatlay composition with crisp shadows and rich texture",
    "Dynamic side-angle motion shot with subtle golden depth bokeh",
    "Atmospheric backlit close-up revealing turning point emotion and clarity",
    "Uplifting golden-hour hero portrait leaving an unforgettable emotional payoff",
  ];

  const normalizedScenes: VideoSceneDTO[] = (raw.videoScenes || [])
    .slice(0, MAX_VIDEO_SCENE_COUNT)
    .map((sc, idx) => {
      let rawCap = sc.caption?.trim() || "";
      let rawVoice = sc.voiceoverLine?.trim() || "";

      if (isHindi) {
        // Keep caption and voiceover 100% aligned in Hindi Devanagari
        if (!hasDevanagari(rawCap) && hasDevanagari(rawVoice)) {
          rawCap = rawVoice.split(/\s+/).slice(0, 6).join(" ");
        } else if (hasDevanagari(rawCap) && rawVoice && !hasDevanagari(rawVoice)) {
          rawVoice = rawCap;
        }
      }

      const caption =
        rawCap ||
        captions[idx] ||
        (idx === 0
          ? raw.hookLine.slice(0, 50)
          : idx === 4
            ? raw.engagementCta?.slice(0, 50) || ctaFallbackCap
            : captions[idx % captions.length]);

      const voiceoverLine = rawVoice || caption;
      const rawHighlight = sc.highlightWord?.trim() || "";
      const highlightOk =
        Boolean(rawHighlight) &&
        (!isHindi || hasDevanagari(rawHighlight)) &&
        caption.toLowerCase().includes(rawHighlight.toLowerCase());

      return {
        sceneNumber: idx + 1,
        imagePrompt:
          sc.imagePrompt?.trim() ||
          `${raw.imagePrompt} — Scene ${idx + 1}: ${fallbackFramings[idx % fallbackFramings.length]}`,
        motionCue: sc.motionCue?.trim() || "Smooth cinematic push-in with warm light sweep",
        caption,
        highlightWord: highlightOk
          ? rawHighlight
          : pickPowerHighlightWord(caption, raw.language),
        voiceoverLine,
        durationSec: 3,
      };
    });

  while (normalizedScenes.length < MIN_VIDEO_SCENE_COUNT) {
    const idx = normalizedScenes.length;
    const cap =
      idx === 0
        ? raw.videoHookOverlay?.trim() || raw.hookLine.slice(0, 48)
        : captions[idx % captions.length] || raw.engagementCta?.slice(0, 48) || genericFallbackCap;
    normalizedScenes.push({
      sceneNumber: idx + 1,
      imagePrompt: `${raw.imagePrompt} — ${fallbackFramings[idx % fallbackFramings.length]}`,
      motionCue:
        idx % 2 === 0
          ? "Dynamic zoom-in with atmospheric particles"
          : "Smooth horizontal parallax pan with cinematic glow",
      caption: cap,
      highlightWord: pickPowerHighlightWord(cap, raw.language),
      voiceoverLine: cap,
      durationSec: 3,
    });
  }

  const combinedScript =
    raw.narrationScript?.trim() ||
    normalizedScenes
      .map((s) => s.voiceoverLine || s.caption)
      .filter(Boolean)
      .join(" ");

  return {
    videoPrompt:
      raw.videoPrompt?.trim() ||
      `5-scene vertical 9:16 Reel sequence with smooth push-ins, parallax transitions, synced voiceover narration, warm rim glow, and kinetic subtitles: ${raw.imagePrompt}`,
    videoMotionStyle: matchedStyle || "Ken Burns Cinematic Zoom",
    videoHookOverlay:
      (isHindi && raw.videoHookOverlay && !hasDevanagari(raw.videoHookOverlay)
        ? normalizedScenes[0]?.caption
        : raw.videoHookOverlay?.trim().slice(0, 65)) ||
      normalizedScenes[0]?.caption ||
      raw.hookLine.trim().slice(0, 55),
    videoCaptions: normalizedScenes.map((s) => s.caption).slice(0, MAX_VIDEO_SCENE_COUNT),
    videoAccentColor: accent,
    videoDurationSec: 15,
    narrationScript: combinedScript,
    audioMood: raw.audioMood?.trim() || "Warm Storytelling",
    videoScenes: normalizedScenes,
  };
}

function getLengthInstruction(length: LengthPreset): string {
  const found = LENGTH_PRESETS.find((l) => l.id === length);
  return found ? `${found.label} (${found.words})` : "Dwell Sweet-Spot (115-175 words)";
}

/**
 * Keeps opening hook + core argument + closing payoff from long sources while cutting excess input tokens.
 */
function compactSourceText(raw: string, maxChars = 1150): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const head = Math.round(maxChars * 0.72);
  const tail = maxChars - head - 5;
  return `${clean.slice(0, head)} ... ${clean.slice(-tail)}`;
}

function buildHumanSystemInstruction(params: {
  platform: SocialPlatform;
  language: ContentLanguage;
  tone: string;
  length: LengthPreset;
  frameworkName: string;
  frameworkOpeningRule: string;
  brandVoice?: BrandVoiceContext;
  historyGuardBlock: string;
}): string {
  const extraBanned = params.brandVoice?.bannedWords ?? [];
  const compactBanned = [...AI_SLOP_BLACKLIST.slice(0, 12), ...extraBanned].join(",");

  const voiceSection = params.brandVoice
    ? [
      params.brandVoice.name || "Brand",
      params.brandVoice.targetAudience ? `Aud:${params.brandVoice.targetAudience.slice(0, 80)}` : "",
      params.brandVoice.toneGuidelines ? `Style:${params.brandVoice.toneGuidelines.slice(0, 120)}` : "",
    ]
      .filter(Boolean)
      .join(" | ")
    : "Creator talking directly over coffee";

  const languageRule =
    params.language === "Hinglish"
      ? "Natural Roman Hinglish."
      : params.language === "Hindi"
        ? "Crisp spoken Devanagari Hindi (warm human flow, NO stiff textbook Hindi)."
        : "Crisp 6th-8th grade everyday English.";

  return `Senior ${params.platform.toUpperCase()} copywriter, SEO strategist & 9:16 Reels director.
VOICE: ${voiceSection}
LANG: ${languageRule} Tone:${params.tone}. Length:${getLengthInstruction(params.length)}.
BAN: ${compactBanned}; no emoji-bullet spam or 'like/comment/share'.
STRUCTURE (${params.frameworkName}: ${params.frameworkOpeningRule}):
- hookLine (55-${FACEBOOK_FOLD_CHAR_LIMIT} chars): irresistible curiosity gap or bold truth above FB fold (makes readers tap "See more").
- postBody: airy \\n\\n mobile lines + 1 mid retention bridge; weave 5 keywords naturally.
- engagementCta: low-friction comment/save question.
- youtubeTitle (<=80 chars): high-CTR curiosity/contrast/number clickable title in ${params.language} ending #Shorts (zero boring summaries).
- videoHookOverlay (3-5 punchy high-tension words in ${params.language}): magnetic TOP-of-video scroll-stopper shown at 0.0-4.0s across full top width — MUST trigger an irresistible watch-till-end open loop (e.g., hidden mistake, shocking truth, urgent warning, or secret payoff; NEVER summarize or repeat Scene 1 voiceoverLine).
MEDIA QUALITY (concise JSON fields):
- VISUALS: 12-18 word vivid English FLUX descriptors (subject+pose, setting, lens/lighting, contrast), zero text in image. Choose scene count dynamically (${MIN_VIDEO_SCENE_COUNT} for punchy tips, 6-${MAX_VIDEO_SCENE_COUNT} for multi-step guides, rich news, or deeper stories — match actual content depth!).
- AUDIO: voiceoverLine = 7-10 crisp spoken words per scene sounding like a bold, confident human creator (short punchy Hindi phrases, natural commas/em-dashes for breath pauses, NO formal bookish words, NO emojis/hashtags, continuous S1->last-scene flow).
- CAPTIONS: 3-5 crisp words per scene in ${params.language} + 1 exact highlightWord from caption.

${params.historyGuardBlock}`;
}

export async function generateHumanPost(params: {
  collectionId?: string | null;
  mode: "idea" | "repurpose";
  inputRaw: string;
  platform: SocialPlatform;
  language: ContentLanguage;
  tone: string;
  length: LengthPreset;
  framework: string;
  brandVoice?: BrandVoiceContext;
  customKeywords?: string[];
  imageStyle: ImageStyle;
  aspectRatio: AspectRatio;
  recommendedAngle?: string;
  onStatus?: (msg: string) => void;
}): Promise<GeneratedPostPayload> {
  const recentHistory = await fetchRecentPostHistory(6, params.collectionId);
  const selectedFramework = pickFramework(params.framework, recentHistory);
  const historyGuardBlock = buildHistoryGuardPromptBlock(recentHistory);

  const systemInstruction = buildHumanSystemInstruction({
    platform: params.platform,
    language: params.language,
    tone: params.tone,
    length: params.length,
    frameworkName: selectedFramework.name,
    frameworkOpeningRule: selectedFramework.openingRule,
    brandVoice: params.brandVoice,
    historyGuardBlock,
  });

  const keywordDirective =
    params.customKeywords && params.customKeywords.length > 0
      ? `Keywords: ${params.customKeywords.slice(0, 6).join(", ")}`
      : "Pick 5 high-reach SEO keywords.";

  const angleDirective = params.recommendedAngle
    ? `Angle: ${params.recommendedAngle.slice(0, 140)}`
    : "";

  const prompt = `${params.mode === "repurpose" ? "REWRITE:" : "IDEA:"}
"""
${compactSourceText(params.inputRaw, 1150)}
"""
${angleDirective}
${keywordDirective} | VisualStyle: ${params.imageStyle} (${params.aspectRatio}).

Output compact JSON matching schema:
- openingPattern (3-4w), hookLine, postBody (don't repeat hook/CTA), engagementCta, alternateHooks (3 distinct <=90c)
- keywordsUsed (5), hashtags (5 #tags), instagramHashtags (8-10 #tags), youtubeTitle (<=80c high-CTR clickable title ending #Shorts), youtubeTags (6-8 clean terms), whyItWorks (1 short line)
- imagePrompt (Scene 1 hero), videoPrompt (1 concise cinematic Reel direction), videoHookOverlay (3-5 high-tension words TOP banner in ${params.language} locking viewers to watch full Reel), videoAccentColor (#fbbf24|#38bdf8|#34d399|#fb7185)
- videoScenes (dynamically ${MIN_VIDEO_SCENE_COUNT}-${MAX_VIDEO_SCENE_COUNT} distinct beats as content demands: Hook -> Conflict -> Shifts/Proofs -> Final Payoff; concise English imagePrompt+motionCue, 3-5w ${params.language} caption, exact highlightWord, spoken 7-10w ${params.language} voiceoverLine).`;

  const { data, modelUsed } = await generateStructuredJson<RawGeminiPostJson>({
    model: AI_MODELS.writerPrimary,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction,
    prompt,
    responseSchema: POST_RESPONSE_SCHEMA,
    temperature: 0.84,
    maxOutputTokens: 2250,
    thinkingBudget: 256,
    timeoutMs: 42_000,
    onStatus: params.onStatus,
  });

  // Low-cost text-only anti-slop repair (non-fatal: keeps initial draft if cleanup times out)
  const combined = `${data.hookLine}\n${data.postBody}\n${data.engagementCta}`;
  const hits = findBlacklistedPhrases(combined, params.brandVoice?.bannedWords);
  let finalData = data;
  let finalModel = modelUsed;

  if (hits.length > 0) {
    try {
      params.onStatus?.(`Polishing clichés (${hits.length} detected) with ${AI_MODELS.triage}...`);
      const cleanupSchema = {
        type: Type.OBJECT,
        properties: {
          hookLine: { type: Type.STRING },
          postBody: { type: Type.STRING },
          engagementCta: { type: Type.STRING },
          alternateHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["hookLine", "postBody", "engagementCta", "alternateHooks"],
      };
      const cleanPass = await generateStructuredJson<{
        hookLine: string;
        postBody: string;
        engagementCta: string;
        alternateHooks: string[];
      }>({
        model: AI_MODELS.triage,
        fallbackModel: AI_MODELS.writerFallback,
        systemInstruction: `Replace clichés (${hits.join(",")}) in ${params.language}. Keep \\n\\n breaks & punch.`,
        prompt: JSON.stringify({
          hookLine: data.hookLine,
          postBody: data.postBody,
          engagementCta: data.engagementCta,
          alternateHooks: data.alternateHooks,
        }),
        responseSchema: cleanupSchema,
        temperature: 0.65,
        maxOutputTokens: 650,
        thinkingBudget: 0,
        timeoutMs: 22_000,
        onStatus: params.onStatus,
      });
      finalData = {
        ...data,
        hookLine: cleanPass.data.hookLine || data.hookLine,
        postBody: cleanPass.data.postBody || data.postBody,
        engagementCta: cleanPass.data.engagementCta || data.engagementCta,
        alternateHooks: cleanPass.data.alternateHooks?.length
          ? cleanPass.data.alternateHooks
          : data.alternateHooks,
      };
      finalModel = cleanPass.modelUsed;
    } catch {
      params.onStatus?.("Cliché polish skipped (keeping primary verified draft).");
    }
  }

  const normalizedHashtags = (finalData.hashtags || [])
    .slice(0, 7)
    .map((tag) => (tag.startsWith("#") ? tag.trim() : `#${tag.trim()}`));

  const analytics = computePostMetrics({
    hookLine: finalData.hookLine,
    postBody: finalData.postBody,
    engagementCta: finalData.engagementCta,
    extraBanned: params.brandVoice?.bannedWords,
    modelWhyItWorks: finalData.whyItWorks,
  });

  const videoPlan = normalizeVideoPlan({
    videoPrompt: finalData.videoPrompt,
    videoMotionStyle: finalData.videoMotionStyle,
    videoHookOverlay: finalData.videoHookOverlay,
    videoAccentColor: finalData.videoAccentColor,
    audioMood: finalData.audioMood,
    videoScenes: finalData.videoScenes,
    hookLine: finalData.hookLine,
    engagementCta: finalData.engagementCta,
    imagePrompt: finalData.imagePrompt,
    language: params.language,
  });

  const igFormatted = buildInstagramFormat({
    hookLine: finalData.hookLine.trim(),
    postBody: finalData.postBody.trim(),
    engagementCta: finalData.engagementCta.trim(),
    hashtags: normalizedHashtags,
    keywordsUsed: (finalData.keywordsUsed || []).slice(0, 8),
    language: params.language,
    videoUrl: "pending",
    instagramHashtags: finalData.instagramHashtags,
  });

  const ytFormatted = buildYouTubeFormat({
    hookLine: finalData.hookLine.trim(),
    postBody: finalData.postBody.trim(),
    engagementCta: finalData.engagementCta.trim(),
    hashtags: normalizedHashtags,
    keywordsUsed: (finalData.keywordsUsed || []).slice(0, 8),
    language: params.language,
    youtubeTitle: finalData.youtubeTitle,
    youtubeTags: finalData.youtubeTags,
    instagramHashtags: igFormatted.hashtags,
  });

  return {
    frameworkUsed: selectedFramework.name,
    openingPattern: finalData.openingPattern,
    hookLine: finalData.hookLine.trim(),
    postBody: finalData.postBody.trim(),
    engagementCta: finalData.engagementCta.trim(),
    hashtags: normalizedHashtags,
    keywordsUsed: (finalData.keywordsUsed || []).slice(0, 8),
    alternateHooks: (finalData.alternateHooks || []).slice(0, 3),
    imagePrompt: finalData.imagePrompt.trim(),
    videoPlan,
    youtubeTitle: ytFormatted.title,
    youtubeDescription: ytFormatted.description,
    youtubeTags: ytFormatted.tags,
    instagramHashtags: igFormatted.hashtags,
    analytics,
    modelUsed: finalModel,
  };
}

export async function refineHumanPost(params: {
  action: RefineAction;
  platform: SocialPlatform;
  language: ContentLanguage;
  hookLine: string;
  postBody: string;
  engagementCta: string;
  alternateHooks: string[];
  whyItWorks?: string;
}): Promise<{
  hookLine: string;
  postBody: string;
  engagementCta: string;
  alternateHooks: string[];
  analytics: PostAnalyticsDTO;
  modelUsed: string;
}> {
  const actionMap: Record<RefineAction, string> = {
    swap_hook:
      "Generate a completely fresh, sharper hookLine (<= 125 chars) and 3 brand-new alternateHooks while keeping the body tightly aligned.",
    spicier_hook:
      "Make the hookLine much bolder, more contrarian, and tension-packed (still <= 125 chars, zero clickbait lies) and upgrade the 3 alternateHooks.",
    simpler_words:
      "Rewrite hookLine, postBody, and engagementCta using simpler 6th-grade everyday words and shorter sentences without losing punch.",
    more_emotion:
      "Deepen the human emotion, relatability, and lived-experience feel of the post while keeping paragraphs airy and scannable.",
    shorten_30:
      "Tighten and cut the total length of postBody by ~30% so every single line hits harder with zero filler.",
  };

  const schema = {
    type: Type.OBJECT,
    properties: {
      hookLine: { type: Type.STRING },
      postBody: { type: Type.STRING },
      engagementCta: { type: Type.STRING },
      alternateHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
      whyItWorks: { type: Type.STRING },
    },
    required: [
      "hookLine",
      "postBody",
      "engagementCta",
      "alternateHooks",
      "whyItWorks",
    ],
  };

  const { data, modelUsed } = await generateStructuredJson<{
    hookLine: string;
    postBody: string;
    engagementCta: string;
    alternateHooks: string[];
    whyItWorks: string;
  }>({
    model: AI_MODELS.writerPrimary,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction: `Refine ${params.platform} post in ${params.language}. Human 6th-grade tone, preserve \\n\\n breaks, ban: ${AI_SLOP_BLACKLIST.slice(0, 10).join(",")}.`,
    prompt: `${actionMap[params.action]}
${JSON.stringify({
      hookLine: params.hookLine,
      postBody: params.postBody,
      engagementCta: params.engagementCta,
    })}`,
    responseSchema: schema,
    temperature: 0.78,
    maxOutputTokens: 700,
    thinkingBudget: 64,
  });

  const analytics = computePostMetrics({
    hookLine: data.hookLine,
    postBody: data.postBody,
    engagementCta: data.engagementCta,
    modelWhyItWorks: data.whyItWorks || params.whyItWorks,
  });

  return {
    hookLine: data.hookLine.trim(),
    postBody: data.postBody.trim(),
    engagementCta: data.engagementCta.trim(),
    alternateHooks: (data.alternateHooks || params.alternateHooks).slice(0, 3),
    analytics,
    modelUsed,
  };
}

/**
 * High-Interaction Polish Pass ("Make More Perfect"):
 * Lightweight text-only critic pass (reuses generated image/video scenes to cut token burn)
 * triggered only when initial draft scores below target hook/human thresholds.
 */
export async function polishPostForMaxInteraction(params: {
  draft: GeneratedPostPayload;
  platform: SocialPlatform;
  language: ContentLanguage;
  extraBanned?: string[];
}): Promise<GeneratedPostPayload> {
  const polishSchema = {
    type: Type.OBJECT,
    properties: {
      openingPattern: { type: Type.STRING },
      hookLine: { type: Type.STRING },
      postBody: { type: Type.STRING },
      engagementCta: { type: Type.STRING },
      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
      keywordsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
      alternateHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
      whyItWorks: { type: Type.STRING },
    },
    required: [
      "openingPattern",
      "hookLine",
      "postBody",
      "engagementCta",
      "hashtags",
      "keywordsUsed",
      "alternateHooks",
      "whyItWorks",
    ],
  };

  const { data, modelUsed } = await generateStructuredJson<{
    openingPattern: string;
    hookLine: string;
    postBody: string;
    engagementCta: string;
    hashtags: string[];
    keywordsUsed: string[];
    alternateHooks: string[];
    whyItWorks: string;
  }>({
    model: AI_MODELS.writerFallback,
    fallbackModel: AI_MODELS.writerStable,
    fallbackModels: [AI_MODELS.triageStable],
    systemInstruction: `Senior Social Editor polishing ${params.platform} (${params.language}) for comments & dwell. hookLine <= ${FACEBOOK_FOLD_CHAR_LIMIT}c, 5 SEO keywords, 5 #hashtags, zero clichés (${AI_SLOP_BLACKLIST.slice(0, 8).join(",")}).`,
    prompt: `UPGRADE:\n${JSON.stringify({
      hookLine: params.draft.hookLine,
      postBody: params.draft.postBody,
      engagementCta: params.draft.engagementCta,
      keywordsUsed: params.draft.keywordsUsed.slice(0, 5),
    })}`,
    responseSchema: polishSchema,
    temperature: 0.72,
    maxOutputTokens: 680,
    thinkingBudget: 0,
  });

  const normalizedHashtags = (data.hashtags?.length ? data.hashtags : params.draft.hashtags)
    .slice(0, 7)
    .map((tag) => (tag.startsWith("#") ? tag.trim() : `#${tag.trim()}`));

  const analytics = computePostMetrics({
    hookLine: data.hookLine,
    postBody: data.postBody,
    engagementCta: data.engagementCta,
    extraBanned: params.extraBanned,
    modelWhyItWorks: data.whyItWorks || params.draft.analytics.whyItWorks,
  });

  return {
    ...params.draft,
    openingPattern: data.openingPattern || params.draft.openingPattern,
    hookLine: data.hookLine.trim(),
    postBody: data.postBody.trim(),
    engagementCta: data.engagementCta.trim(),
    hashtags: normalizedHashtags,
    keywordsUsed:
      data.keywordsUsed?.length > 0 ? data.keywordsUsed.slice(0, 8) : params.draft.keywordsUsed,
    alternateHooks:
      data.alternateHooks?.length > 0
        ? data.alternateHooks.slice(0, 3)
        : params.draft.alternateHooks,
    analytics,
    modelUsed,
  };
}

export async function generateVideoPlanForPost(params: {
  hookLine: string;
  postBody: string;
  engagementCta: string;
  imagePrompt: string;
  language: ContentLanguage;
  preferredMotionStyle?: VideoMotionStyle;
}): Promise<VideoPlanDTO> {
  const schema = {
    type: Type.OBJECT,
    properties: {
      videoPrompt: { type: Type.STRING },
      videoMotionStyle: { type: Type.STRING, enum: [...VIDEO_MOTION_STYLES] },
      videoHookOverlay: { type: Type.STRING },
      videoAccentColor: { type: Type.STRING },
      audioMood: { type: Type.STRING, enum: [...AUDIO_MOOD_OPTIONS] },
      videoScenes: { type: Type.ARRAY, items: VIDEO_SCENE_SCHEMA },
    },
    propertyOrdering: [
      "videoPrompt",
      "videoMotionStyle",
      "videoHookOverlay",
      "videoAccentColor",
      "audioMood",
      "videoScenes",
    ],
    required: [
      "videoPrompt",
      "videoMotionStyle",
      "videoHookOverlay",
      "videoAccentColor",
      "audioMood",
      "videoScenes",
    ],
  };

  const { data } = await generateStructuredJson<{
    videoPrompt: string;
    videoMotionStyle: string;
    videoHookOverlay: string;
    videoAccentColor: string;
    audioMood: string;
    videoScenes: RawGeminiSceneJson[];
  }>({
    model: AI_MODELS.writerPrimary,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction: `9:16 Reels Director & Storyboard Scriptwriter. Build ${MIN_VIDEO_SCENE_COUNT}-${MAX_VIDEO_SCENE_COUNT} visually distinct scenes dynamically matching content complexity (Hook->Tension->Steps/Shifts->Proof->Payoff) forming 1 continuous spoken story.
- imagePrompt & motionCue: English FLUX prompts (12-18w, concrete subject/lighting/lens, ZERO text).
- voiceoverLine: bold, confident human-creator spoken ${params.language} (7-10w/scene with commas/em-dashes for breath pauses, natural conversational conviction, ZERO bookish phrasing/emojis/hashtags).
- videoHookOverlay: punchy 3-5w scroll-stopping TOP-of-video curiosity gap in ${params.language} making viewers stay until the end (never repeat Scene 1).
- caption: crisp 3-5w ${params.language} display line + 1 exact highlightWord.`,
    prompt: `${JSON.stringify({
      hook: params.hookLine,
      body: params.postBody.slice(0, 650),
      cta: params.engagementCta,
      visual: params.imagePrompt,
      motion: params.preferredMotionStyle || "auto",
      lang: params.language,
    })}`,
    responseSchema: schema,
    temperature: 0.8,
    maxOutputTokens: 1300,
    thinkingBudget: 128,
  });

  return normalizeVideoPlan({
    ...data,
    videoMotionStyle: params.preferredMotionStyle || data.videoMotionStyle,
    hookLine: params.hookLine,
    engagementCta: params.engagementCta,
    imagePrompt: params.imagePrompt,
    language: params.language,
  });
}
