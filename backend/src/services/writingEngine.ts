import { Type } from "@google/genai";
import {
  AI_MODELS,
  AI_SLOP_BLACKLIST,
  FACEBOOK_FOLD_CHAR_LIMIT,
  LENGTH_PRESETS,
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
    videoMotionStyle: { type: Type.STRING },
    videoHookOverlay: { type: Type.STRING },
    videoAccentColor: { type: Type.STRING },
    audioMood: { type: Type.STRING },
    videoScenes: { type: Type.ARRAY, items: VIDEO_SCENE_SCHEMA },
    youtubeTitle: { type: Type.STRING },
    youtubeTags: { type: Type.ARRAY, items: { type: Type.STRING } },
    instagramHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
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
    .slice(0, 5);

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
    "Uplifting golden-hour hero portrait leaving an unforgettable emotional payoff",
  ];

  const normalizedScenes: VideoSceneDTO[] = (raw.videoScenes || [])
    .slice(0, 5)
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

  while (normalizedScenes.length < 5) {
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
    videoCaptions: normalizedScenes.map((s) => s.caption).slice(0, 5),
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
  const compactBanned = [...AI_SLOP_BLACKLIST.slice(0, 14), ...extraBanned].join(", ");

  const voiceSection = params.brandVoice
    ? [
        `VOICE: ${params.brandVoice.name || "Custom"}`,
        params.brandVoice.targetAudience ? `Audience: ${params.brandVoice.targetAudience}` : "",
        params.brandVoice.toneGuidelines ? `Guidelines: ${params.brandVoice.toneGuidelines}` : "",
      ]
        .filter(Boolean)
        .join(" | ")
    : "VOICE: Authentic grounded creator talking directly to the reader.";

  const languageRule =
    params.language === "Hinglish"
      ? "Write conversational Hinglish (natural Roman Hindi + everyday English)."
      : params.language === "Hindi"
        ? "Write warm, crisp modern Hindi (Devanagari). Sound like an insightful friend—NEVER robotic textbook Hindi or clichés ('इस तेज़-तर्रार दुनिया में', 'अत्यंत महत्वपूर्ण')."
        : "Write crisp, everyday human English (6th-8th grade readability).";

  return `Elite ${params.platform.toUpperCase()} copywriter, SEO strategist & 9:16 Reels storyboard director.
${voiceSection}

RULES:
1. ${languageRule} Tone: ${params.tone}. Length: ${getLengthInstruction(params.length)}.
2. BANNED CLICHÉS: ${compactBanned}. No emoji bullet spam or "Like/comment/share".
3. FB ALGO + DWELL:
   - hookLine (55-${FACEBOOK_FOLD_CHAR_LIMIT} chars): instant curiosity/tension above "See more" fold.
   - postBody: airy mobile spacing (\\n\\n), crisp 1-2 line rhythm, 1 natural retention bridge mid-post.
   - engagementCta: specific low-friction question/choice that sparks comments.
4. HIGH-REACH SEO & HASHTAGS: Weave 5-8 high-reach discovery keywords into postBody + return them in keywordsUsed. Return 5-7 high-reach hashtags (mix broad + niche, # prefix).
5. FRAMEWORK "${params.frameworkName}": ${params.frameworkOpeningRule}
6. VISUALS: English prompts optimized for FLUX (concrete subject, framing, dramatic lighting, NO cluttered text).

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
}): Promise<GeneratedPostPayload> {
  const recentHistory = await fetchRecentPostHistory(8, params.collectionId);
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
      ? `Target keywords to weave naturally: ${params.customKeywords.join(", ")}.`
      : "Pick 5-8 high-reach discovery keywords & weave naturally.";

  const angleDirective = params.recommendedAngle
    ? `Fresh Angle: ${params.recommendedAngle}`
    : "";

  const prompt = `${
    params.mode === "repurpose" ? "REWRITE ORIGINAL:" : "TURN IDEA INTO POST:"
  }
"""
${params.inputRaw.trim().slice(0, 1800)}
"""
${angleDirective}
${keywordDirective}
Style: ${params.imageStyle} (${params.aspectRatio}).

Return JSON:
- openingPattern: 3-5 word hook pattern
- hookLine, postBody (no repeated hook/CTA), engagementCta, alternateHooks (3 distinct)
- keywordsUsed (5-8 high-reach keywords), hashtags (5-7 high-reach tags with #)
- imagePrompt: English 9:16 Scene 1 hero FLUX prompt
- videoPrompt: English overall 9:16 Reel direction (transitions, lighting, rhythm)
- videoMotionStyle: "Ken Burns Cinematic Zoom" | "Parallax Pan + Glow" | "Story Reel Reveal" | "Minimalist Pulse"
- videoHookOverlay: crisp 4-7 word ${params.language} opening line
- videoAccentColor: vivid hex (#f59e0b, #38bdf8, #10b981, #ec4899)
- audioMood: "Warm Storytelling" | "Inspiring Cinematic" | "Upbeat Creator" | "Calm Deep Focus"
- videoScenes: 5 visually DIFFERENT 9:16 scenes (Hook -> Tension -> Turning Point -> Action -> Payoff) forming ONE connected story. ZERO text in images. Each: sceneNumber (1..5), unique English imagePrompt, English motionCue, 4-6 word ${params.language} caption (Hindi=pure Devanagari), 1 power highlightWord from caption, cohesive 7-11 word spoken ${params.language} voiceoverLine (comma-paced storytelling flow, no emojis/hashtags).
- youtubeTitle: punchy <= 90 char YouTube Shorts title in ${params.language} ending with #Shorts
- youtubeTags: 8-12 clean YouTube search keyword tags (no # symbol)
- instagramHashtags: 10-14 high-reach Instagram niche + broad hashtags with # prefix
- whyItWorks: 1 sentence on hook & dwell psychology.`;

  const { data, modelUsed } = await generateStructuredJson<RawGeminiPostJson>({
    model: AI_MODELS.writerPrimary,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction,
    prompt,
    responseSchema: POST_RESPONSE_SCHEMA,
    temperature: 0.85,
    maxOutputTokens: 2300,
  });

  // Compact text-only anti-slop pass (never re-generates 5 full videoScenes)
  const combined = `${data.hookLine}\n${data.postBody}\n${data.engagementCta}`;
  const hits = findBlacklistedPhrases(combined, params.brandVoice?.bannedWords);
  let finalData = data;
  let finalModel = modelUsed;

  if (hits.length > 0) {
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
      model: AI_MODELS.writerPrimary,
      fallbackModel: AI_MODELS.writerFallback,
      systemInstruction: `Remove banned clichés (${hits.join(", ")}) in ${params.language}. Preserve tone, \\n\\n breaks, and human punch.`,
      prompt: JSON.stringify({
        hookLine: data.hookLine,
        postBody: data.postBody,
        engagementCta: data.engagementCta,
        alternateHooks: data.alternateHooks,
      }),
      responseSchema: cleanupSchema,
      temperature: 0.72,
      maxOutputTokens: 900,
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
    systemInstruction: `You are refining an existing ${params.platform} post in ${params.language}.
Keep it 100% human, 6th-8th grade readability, zero AI clichés (${AI_SLOP_BLACKLIST.slice(0, 12).join(", ")}), and preserve \\n\\n spacing.`,
    prompt: `INSTRUCTION: ${actionMap[params.action]}

CURRENT POST:
hookLine: ${params.hookLine}
postBody: ${params.postBody}
engagementCta: ${params.engagementCta}`,
    responseSchema: schema,
    temperature: 0.8,
    maxOutputTokens: 900,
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
    model: AI_MODELS.writerPrimary,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction: `Ruthless Senior Social Editor polishing a ${params.platform} post in ${params.language} for maximum comments, saves & dwell time. Keep hookLine <= ${FACEBOOK_FOLD_CHAR_LIMIT} chars, crisp retention bridge, 5-8 high-reach keywords, 5-7 high-reach hashtags, zero AI clichés (${AI_SLOP_BLACKLIST.slice(0, 10).join(", ")}).`,
    prompt: `UPGRADE THIS DRAFT:
hookLine: ${params.draft.hookLine}
postBody: ${params.draft.postBody}
engagementCta: ${params.draft.engagementCta}
keywordsUsed: ${params.draft.keywordsUsed.join(", ")}`,
    responseSchema: polishSchema,
    temperature: 0.72,
    maxOutputTokens: 1100,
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
      videoMotionStyle: { type: Type.STRING },
      videoHookOverlay: { type: Type.STRING },
      videoAccentColor: { type: Type.STRING },
      audioMood: { type: Type.STRING },
      videoScenes: { type: Type.ARRAY, items: VIDEO_SCENE_SCHEMA },
    },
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
    systemInstruction: `You are a viral 9:16 Reels Director, Scriptwriter & Visual Storyboard Designer.
Create ONE cohesive 5-scene vertical 9:16 Reel storyboard (5 distinct content-matched scenes combined into one video with synced audio narration and captions).
EVERY scene must depict a DIFFERENT visual subject, setting, and camera angle directly describing the post content so Cloudflare FLUX generates 5 visibly different images.
Write videoHookOverlay, scene captions, highlightWord, voiceoverLine, and narrationScript in ${params.language} — natural, human, engaging, zero emojis/hashtags in voiceoverLine.`,
    prompt: `POST HOOK: ${params.hookLine}
POST BODY: ${params.postBody.slice(0, 900)}
CTA: ${params.engagementCta}
BASE VISUAL CONCEPT: ${params.imagePrompt}
PREFERRED MOTION STYLE: ${params.preferredMotionStyle || "Auto-pick best"}

Return strict JSON:
- videoPrompt: overall multi-scene camera/lighting/audio/rhythm prompt in English
- videoMotionStyle: one of "Ken Burns Cinematic Zoom", "Parallax Pan + Glow", "Story Reel Reveal", "Minimalist Pulse"
- videoHookOverlay: punchy 4-7 word opening Reel headline in ${params.language}
- videoAccentColor: vivid hex color matching visual mood (e.g. "#f59e0b", "#6366f1")
- audioMood: one of "Warm Storytelling", "Inspiring Cinematic", "Upbeat Creator", "Calm Deep Focus"
- videoScenes: exactly 5 distinct vertical 9:16 scenes (sceneNumber 1..5, distinct imagePrompt in English, motionCue in English, caption in ${params.language}, highlightWord in ${params.language}, and connected natural spoken voiceoverLine in ${params.language} flowing seamlessly from Scene 1 to Scene 5 like a real human storyteller with natural commas for cadence)`,
    responseSchema: schema,
    temperature: 0.82,
    maxOutputTokens: 1150,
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
