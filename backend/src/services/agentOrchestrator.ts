import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "@google/genai";
import {
  AI_MODELS,
  type AspectRatio,
  type ContentLanguage,
  type ImageStyle,
  type NarratorPitchPreset,
  type PublishTargetPlatform,
  type SocialPlatform,
  type WatchlistPlatform,
} from "../shared/constants";
import { generateStructuredJson, isGeminiConfigured } from "../ai/genai";
import { connectToDatabase } from "../db/mongodb";
import type { AgentAnalysisDTO } from "../shared/types";
import { AccountCollection } from "../models/AccountCollection";
import { AgentRunLog, type IAgentRunLogEntry } from "../models/AgentRunLog";
import { AnalyzedSourcePost } from "../models/AnalyzedSourcePost";
import {
  AutomationConfig,
  type LiveAutomationStage,
} from "../models/AutomationConfig";
import { BrandVoice } from "../models/BrandVoice";
import { GeneratedPost } from "../models/GeneratedPost";
import { TrackedSource, type ITrackedSource } from "../models/TrackedSource";
import {
  ensureDefaultCollection,
  getAutomationConfigKey,
  isValidObjectId,
} from "./collectionService";
import { renderReelMp4WithFfmpeg } from "./ffmpegVideoService";
import {
  generateStoryboardVisuals,
  generateVisualForPost,
} from "./imageService";
import {
  normalizePublishPlatforms,
  publishPostToPlatforms,
} from "./multiPlatformPublisher";
import {
  extractSinglePostFromUrl,
  fetchPostsForSource,
  type ScrapedPostItem,
} from "./scraperService";
import {
  fetchLocalTrends,
  pickTopViralTrendsWithAi,
} from "./trendsService";
import {
  generateHumanPost,
  polishPostForMaxInteraction,
  type BrandVoiceContext,
} from "./writingEngine";

const TRIAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isNoiseOrAd: { type: Type.BOOLEAN },
    worthinessScore: { type: Type.NUMBER },
    coreTopic: { type: Type.STRING },
    hookPatternUsed: { type: Type.STRING },
    emotionalTrigger: { type: Type.STRING },
    whyItPerformed: { type: Type.STRING },
    extractedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendedAngle: { type: Type.STRING },
  },
  required: [
    "isNoiseOrAd",
    "worthinessScore",
    "coreTopic",
    "hookPatternUsed",
    "emotionalTrigger",
    "whyItPerformed",
    "extractedKeywords",
    "recommendedAngle",
  ],
};

export function mapWatchlistToTargetPlatform(
  platform: WatchlistPlatform,
  preferFacebook = false
): SocialPlatform {
  if (
    preferFacebook ||
    platform === "youtube" ||
    platform === "bluesky" ||
    platform === "reddit" ||
    platform === "rss"
  ) {
    return "facebook";
  }
  return platform;
}

function computeInteractionPriority(
  metrics: { likes: number; comments: number; shares: number; views: number },
  worthinessScore: number
): number {
  const weightedEngagement =
    (metrics.likes || 0) + (metrics.comments || 0) * 3 + (metrics.shares || 0) * 5;
  const engagementBonus =
    weightedEngagement > 0
      ? Math.min(35, Math.round(Math.log10(1 + weightedEngagement) * 7))
      : 0;
  return worthinessScore + engagementBonus;
}

function formatPipelineError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || "Unknown error");
  const trimmed = raw.trim();
  const jsonStart = trimmed.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        const prefix = parsed.error.code
          ? `AI ${parsed.error.code}${parsed.error.status ? ` ${parsed.error.status}` : ""}`
          : "AI Error";
        const head = jsonStart > 0 ? `${trimmed.slice(0, jsonStart).trim()} ` : "";
        return `${head}${prefix}: ${parsed.error.message}`;
      }
    } catch {
      // Fallback to raw trimmed string
    }
  }
  return trimmed;
}

function quickHeuristicNoiseCheck(originalText: string): AgentAnalysisDTO | null {
  const clean = originalText.trim();
  if (clean.length < 25) {
    return {
      isNoiseOrAd: true,
      worthinessScore: 10,
      coreTopic: "Too short / low-context snippet",
      hookPatternUsed: "None",
      emotionalTrigger: "None",
      whyItPerformed: "Filtered locally (under 25 chars) with zero AI tokens.",
      extractedKeywords: [],
      recommendedAngle: "",
    };
  }

  const lower = clean.toLowerCase();
  const spamSignals = [
    /\b(use code|promo code|coupon code|flat \d+% off|limited time offer)\b/i,
    /\b(giveaway|link in bio to buy|dm to order|shop now|buy now)\b/i,
    /\b(subscribe to my telegram|join whatsapp group)\b/i,
  ];
  const urlMatches = lower.match(/https?:\/\//g)?.length || 0;
  if (
    spamSignals.some((re) => re.test(lower)) ||
    (urlMatches >= 2 && clean.length < 180)
  ) {
    return {
      isNoiseOrAd: true,
      worthinessScore: 15,
      coreTopic: "Promo / link-drop noise",
      hookPatternUsed: "Promo",
      emotionalTrigger: "None",
      whyItPerformed: "Filtered locally as promotional/spam noise (0 AI tokens).",
      extractedKeywords: [],
      recommendedAngle: "",
    };
  }

  return null;
}

const BATCH_TRIAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          i: { type: Type.NUMBER },
          noise: { type: Type.BOOLEAN },
          score: { type: Type.NUMBER },
          topic: { type: Type.STRING },
          hook: { type: Type.STRING },
          trig: { type: Type.STRING },
          angle: { type: Type.STRING },
          kw: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["i", "noise", "score", "topic", "hook", "trig", "angle", "kw"],
      },
    },
  },
  required: ["items"],
};

export async function analyzeRawPostWithGemini(params: {
  platform: WatchlistPlatform;
  originalText: string;
  metrics?: { likes: number; comments: number; shares: number; views: number };
}): Promise<AgentAnalysisDTO> {
  const localFilter = quickHeuristicNoiseCheck(params.originalText);
  if (localFilter) {
    return localFilter;
  }

  const metricsStr = params.metrics
    ? `L:${params.metrics.likes} C:${params.metrics.comments} S:${params.metrics.shares} V:${params.metrics.views}`
    : "";

  const { data } = await generateStructuredJson<AgentAnalysisDTO>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.triageStable,
    fallbackModels: [AI_MODELS.writerStable, AI_MODELS.writerFallback],
    systemInstruction: `Social Analyst. Compact JSON: worthinessScore (0-100), isNoiseOrAd, coreTopic, hookPatternUsed, emotionalTrigger, 4 SEO extractedKeywords, 1 recommendedAngle, short whyItPerformed.`,
    prompt: `${params.platform} ${metricsStr}\n${params.originalText.trim().slice(0, 420)}`,
    responseSchema: TRIAGE_RESPONSE_SCHEMA,
    temperature: 0.25,
    maxOutputTokens: 240,
    thinkingBudget: 0,
  });

  return {
    isNoiseOrAd: Boolean(data.isNoiseOrAd),
    worthinessScore: Math.max(0, Math.min(100, Math.round(data.worthinessScore))),
    coreTopic: data.coreTopic || "General Topic",
    hookPatternUsed: data.hookPatternUsed || "Observation",
    emotionalTrigger: data.emotionalTrigger || "Curiosity",
    whyItPerformed: data.whyItPerformed || "",
    extractedKeywords: (data.extractedKeywords || []).slice(0, 6),
    recommendedAngle: data.recommendedAngle || "",
  };
}

async function analyzeBatchPostsWithGemini(params: {
  platform: WatchlistPlatform;
  items: ScrapedPostItem[];
}): Promise<AgentAnalysisDTO[]> {
  if (params.items.length === 0) return [];
  if (params.items.length === 1) {
    const one = await analyzeRawPostWithGemini({
      platform: params.platform,
      originalText: params.items[0].originalText,
      metrics: params.items[0].metrics,
    });
    return [one];
  }

  const compactPayload = params.items.map((item, i) => ({
    i,
    m: item.metrics
      ? `L${item.metrics.likes} C${item.metrics.comments} V${item.metrics.views}`
      : "",
    t: item.originalText.trim().replace(/\s+/g, " ").slice(0, 220),
  }));

  const { data } = await generateStructuredJson<{
    items: Array<{
      i: number;
      noise: boolean;
      score: number;
      topic: string;
      hook: string;
      trig: string;
      angle: string;
      kw: string[];
    }>;
  }>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.triageStable,
    fallbackModels: [AI_MODELS.writerStable, AI_MODELS.writerFallback],
    systemInstruction: `Score ${params.platform} posts in compact JSON. For each i: noise(ad/promo bool), score(0-100), short topic, hook, trig, 1 fresh angle, 4 SEO kw.`,
    prompt: JSON.stringify(compactPayload),
    responseSchema: BATCH_TRIAGE_RESPONSE_SCHEMA,
    temperature: 0.25,
    maxOutputTokens: Math.min(1200, 140 * params.items.length),
    thinkingBudget: 0,
  });

  const byIdx = new Map((data.items || []).map((entry) => [entry.i, entry]));
  return params.items.map((_, idx) => {
    const row = byIdx.get(idx);
    if (!row) {
      return {
        isNoiseOrAd: false,
        worthinessScore: 68,
        coreTopic: "General Topic",
        hookPatternUsed: "Observation",
        emotionalTrigger: "Curiosity",
        whyItPerformed: "Scored via compact batch triage.",
        extractedKeywords: [],
        recommendedAngle: "",
      };
    }
    return {
      isNoiseOrAd: Boolean(row.noise),
      worthinessScore: Math.max(0, Math.min(100, Math.round(row.score || 60))),
      coreTopic: row.topic || "General Topic",
      hookPatternUsed: row.hook || "Observation",
      emotionalTrigger: row.trig || "Curiosity",
      whyItPerformed: `Batch triage score ${Math.round(row.score || 60)}/100.`,
      extractedKeywords: (row.kw || []).slice(0, 5),
      recommendedAngle: row.angle || "",
    };
  });
}

async function resolveEffectiveCollection(collectionId?: string | null): Promise<{
  id: string;
  configKey: string;
}> {
  if (collectionId && collectionId !== "default" && isValidObjectId(collectionId)) {
    const found = await AccountCollection.findById(collectionId)
      .select("_id isDefault")
      .lean();
    if (found) {
      const id = String(found._id);
      return { id, configKey: getAutomationConfigKey(id, Boolean(found.isDefault)) };
    }
  }
  const def = await ensureDefaultCollection();
  const id = String(def._id);
  return { id, configKey: getAutomationConfigKey(id, true) };
}

async function loadDefaultBrandVoice(collectionId?: string | null): Promise<{
  id?: string;
  context?: BrandVoiceContext;
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  narratorVoice?: string;
  narratorPitch?: NarratorPitchPreset;
  voiceSampleDataUrl?: string;
  captionStyle?: "typing" | "pill" | "clean";
  captionAccentColor?: string;
}> {
  const scope = collectionId && collectionId !== "default" ? { collectionId } : {};
  const voice =
    (await BrandVoice.findOne({ ...scope, isDefault: true }).lean()) ||
    (await BrandVoice.findOne(scope).sort({ createdAt: 1 }).lean());

  if (!voice) {
    return {
      defaultLanguage: "English",
      defaultPlatform: "facebook",
    };
  }

  return {
    id: String(voice._id),
    context: {
      name: voice.name,
      pageHandle: voice.pageHandle,
      targetAudience: voice.targetAudience,
      toneGuidelines: voice.toneGuidelines,
      bannedWords: voice.bannedWords,
    },
    defaultLanguage: voice.defaultLanguage || "English",
    defaultPlatform: voice.defaultPlatform || "facebook",
    narratorVoice: voice.narratorVoice || "auto",
    narratorPitch: voice.narratorPitch || "warm",
    voiceSampleDataUrl: voice.voiceSampleDataUrl || undefined,
    captionStyle: voice.captionStyle || undefined,
    captionAccentColor: voice.captionAccentColor || undefined,
  };
}

async function isStopRequested(configKey = "default"): Promise<boolean> {
  try {
    const doc = await AutomationConfig.findOne({ key: configKey })
      .select("stopRequested")
      .lean();
    return Boolean(doc?.stopRequested);
  } catch {
    return false;
  }
}

async function reportLiveProgress(
  stage: LiveAutomationStage,
  progress: number,
  message: string,
  configKey = "default",
  collectionId?: string
) {
  try {
    await AutomationConfig.findOneAndUpdate(
      { key: configKey },
      {
        $set: {
          ...(collectionId && collectionId !== "default" ? { collectionId } : {}),
          liveStage: stage,
          liveProgress: progress,
          liveMessage: message,
        },
      },
      { upsert: true }
    );
  } catch {
    // non-fatal progress telemetry
  }
}

export async function rewriteAndQueueAnalyzedPost(params: {
  collectionId?: string;
  configKey?: string;
  analyzedDocId: string;
  originalText: string;
  analysis: AgentAnalysisDTO;
  targetPlatform: SocialPlatform;
  targetLanguage?: ContentLanguage;
  targetTone?: string;
  autoPublish: boolean;
  publishPlatforms?: PublishTargetPlatform[];
  autoGenerateReels?: boolean;
  highInteractionPolish?: boolean;
  freshRotationNote?: string;
  addLog: (level: "info" | "warn" | "error", message: string) => void;
}): Promise<{ generatedPostId: string; autoPublished: boolean }> {
  const effective = params.collectionId && params.configKey
    ? { id: params.collectionId, configKey: params.configKey }
    : await resolveEffectiveCollection(params.collectionId);

  const voiceInfo = await loadDefaultBrandVoice(effective.id);
  const selectedLanguage = params.targetLanguage || voiceInfo.defaultLanguage;
  const selectedTone = params.targetTone || "Sharp & Conversational";
  const imageStyle: ImageStyle = "Editorial Photography";
  const wantReels = params.autoGenerateReels ?? true;
  const aspectRatio: AspectRatio = wantReels ? "9:16" : "4:5";

  await reportLiveProgress(
    "rewriting",
    58,
    `Stage 3/5: Rewriting "${params.analysis.coreTopic}" in ${selectedLanguage}...`,
    effective.configKey,
    effective.id
  );

  // Stage 3: Unique Rewrite (timeout-guarded + circuit-broken Gemini chain)
  let stage3Pct = 58;
  let generated = await generateHumanPost({
    collectionId: effective.id,
    mode: "repurpose",
    inputRaw: params.originalText,
    platform: params.targetPlatform,
    language: selectedLanguage,
    tone: selectedTone,
    length: "medium",
    framework: "Auto-Rotate",
    brandVoice: voiceInfo.context,
    customKeywords: params.analysis.extractedKeywords,
    imageStyle,
    aspectRatio,
    recommendedAngle: params.freshRotationNote
      ? `${params.analysis.recommendedAngle} — ${params.freshRotationNote}`
      : params.analysis.recommendedAngle,
    onStatus: (statusMsg) => {
      stage3Pct = Math.min(68, stage3Pct + 2);
      void reportLiveProgress(
        "rewriting",
        stage3Pct,
        `Stage 3/5: ${statusMsg}`,
        effective.configKey,
        effective.id
      );
      params.addLog("info", statusMsg);
    },
  });

  if (
    params.highInteractionPolish &&
    (generated.analytics.hookScore < 70 || generated.analytics.humanFeelScore < 74)
  ) {
    await reportLiveProgress(
      "rewriting",
      70,
      `Stage 3/5: Polishing ${selectedLanguage} hook & Facebook comment trigger...`,
      effective.configKey,
      effective.id
    );
    generated = await polishPostForMaxInteraction({
      draft: generated,
      platform: params.targetPlatform,
      language: selectedLanguage,
      extraBanned: voiceInfo.context?.bannedWords,
    });
    params.addLog(
      "info",
      `Perfected ${selectedLanguage} post via targeted polish pass (Hook ${generated.analytics.hookScore}/100, Human ${generated.analytics.humanFeelScore}%).`
    );
  } else {
    params.addLog(
      "info",
      `Generated high-interaction ${selectedLanguage} post in 1 pass (Hook ${generated.analytics.hookScore}/100, Human ${generated.analytics.humanFeelScore}%).`
    );
  }

  // Stage 4: Visual Generation (Dynamic 5–9 Cloudflare 9:16 Scenes when Reels mode enabled)
  const targetSceneCount = Math.max(1, generated.videoPlan.videoScenes.length);
  await reportLiveProgress(
    "imaging",
    72,
    wantReels
      ? `Stage 4/6: Generating ${targetSceneCount} distinct Cloudflare 9:16 scene visuals...`
      : "Stage 4/5: Rendering scroll-stopping feed visual...",
    effective.configKey,
    effective.id
  );
  let imageUrl = "";
  let imageModelUsed: string = AI_MODELS.imageDefault;
  let resolvedVideoScenes = generated.videoPlan.videoScenes;
  let videoUrl = "";
  let videoLocalPath = "";
  let videoDurationSec = generated.videoPlan.videoDurationSec || 15;

  try {
    if (wantReels) {
      const storyboard = await generateStoryboardVisuals({
        scenes: generated.videoPlan.videoScenes,
        imageStyle,
        aspectRatio: "9:16",
        model: AI_MODELS.imageDefault,
        hookContext: generated.hookLine,
        onSceneProgress: (doneCount, totalCount) => {
          const pct = 72 + Math.round((doneCount / Math.max(1, totalCount)) * 11);
          void reportLiveProgress(
            "imaging",
            pct,
            `Stage 4/6: Scene ${doneCount}/${totalCount} 9:16 visual ready...`,
            effective.configKey,
            effective.id
          );
        },
      });
      resolvedVideoScenes = storyboard.scenes;
      imageUrl =
        storyboard.scenes.find((s) => Boolean(s.imageUrl))?.imageUrl || "";
      imageModelUsed = storyboard.modelUsed;
      params.addLog(
        "info",
        `Generated ${storyboard.scenes.filter((s) => s.imageUrl).length} distinct 9:16 scene visuals via ${imageModelUsed}.`
      );
    } else {
      const visual = await generateVisualForPost({
        imagePrompt: generated.imagePrompt,
        imageStyle,
        aspectRatio,
        model: AI_MODELS.imageDefault,
        hookContext: generated.hookLine,
      });
      imageUrl = visual.imageUrl;
      imageModelUsed = visual.modelUsed;
      params.addLog("info", `Generated visual with ${imageModelUsed} (${imageUrl}).`);
    }
  } catch (imgErr) {
    const msg = imgErr instanceof Error ? imgErr.message : "Image generation skipped";
    params.addLog("warn", `Visual generation fallback (saved text-only): ${msg}`);
  }

  // Stage 5: FFmpeg 9:16 MP4 Reel with synced voiceover audio & captions
  if (wantReels && imageUrl) {
    try {
      await reportLiveProgress(
        "audio",
        84,
        `Stage 5/6: Synthesizing ${selectedLanguage} audio & rendering FFmpeg 9:16 MP4 Reel...`,
        effective.configKey,
        effective.id
      );
      const mp4 = await renderReelMp4WithFfmpeg({
        scenes: resolvedVideoScenes,
        fallbackImageUrl: imageUrl,
        language: selectedLanguage,
        hookOverlay: generated.videoPlan.videoHookOverlay,
        motionStyle: generated.videoPlan.videoMotionStyle,
        captionStyle: voiceInfo.captionStyle || "typing",
        accentColor: voiceInfo.captionAccentColor || generated.videoPlan.videoAccentColor,
        narratorVoice: voiceInfo.narratorVoice,
        narratorPitch: voiceInfo.narratorPitch,
        voiceSampleDataUrl: voiceInfo.voiceSampleDataUrl,
        audioMood: generated.videoPlan.audioMood,
        onProgress: (pct, msg) => {
          void reportLiveProgress(
            "audio",
            Math.min(93, 84 + Math.round(pct * 0.09)),
            `Stage 5/6: ${msg}`,
            effective.configKey,
            effective.id
          );
        },
      });
      videoUrl = mp4.videoUrl;
      videoLocalPath = mp4.localPath;
      videoDurationSec = mp4.durationSec;
      if (mp4.updatedScenes && mp4.updatedScenes.length > 0) {
        resolvedVideoScenes = mp4.updatedScenes;
      }
      if (mp4.aiClipNote) {
        params.addLog("info", mp4.aiClipNote);
      }
      params.addLog(
        "info",
        `Rendered ${mp4.durationSec}s FFmpeg 9:16 MP4 Reel (${mp4.sceneCount} scenes, ${mp4.voiceoverCount} synced voiceovers) -> ${videoUrl}`
      );
    } catch (vidErr) {
      const msg = vidErr instanceof Error ? vidErr.message : "FFmpeg MP4 skipped";
      params.addLog("warn", `FFmpeg MP4 generation warning: ${msg}`);
    }
  }

  const savedPost = await GeneratedPost.create({
    collectionId: effective.id,
    origin: "agent",
    sourcePostId: params.analyzedDocId,
    brandVoiceId: voiceInfo.id ?? null,
    inputRaw: params.originalText,
    platform: params.targetPlatform,
    language: selectedLanguage,
    tone: selectedTone,
    frameworkUsed: generated.frameworkUsed,
    openingPattern: generated.openingPattern,
    hookLine: generated.hookLine,
    postBody: generated.postBody,
    engagementCta: generated.engagementCta,
    hashtags: generated.hashtags,
    keywordsUsed: generated.keywordsUsed,
    alternateHooks: generated.alternateHooks,
    imagePrompt: generated.imagePrompt,
    imageUrl,
    imageStyle,
    aspectRatio,
    imageModelUsed,
    videoPrompt: generated.videoPlan.videoPrompt,
    videoMotionStyle: generated.videoPlan.videoMotionStyle,
    videoHookOverlay: generated.videoPlan.videoHookOverlay,
    videoCaptions: generated.videoPlan.videoCaptions,
    videoAccentColor: generated.videoPlan.videoAccentColor,
    videoDurationSec,
    videoUrl,
    narrationScript: generated.videoPlan.narrationScript,
    audioMood: generated.videoPlan.audioMood,
    videoScenes: resolvedVideoScenes,
    youtubeTitle: generated.youtubeTitle,
    youtubeDescription: generated.youtubeDescription,
    youtubeTags: generated.youtubeTags,
    instagramHashtags: generated.instagramHashtags,
    analytics: generated.analytics,
    status: "ready",
    publishedPlatformPostId: null,
    isFavorite: false,
  });

  let autoPublished = false;
  const targetPlatforms = normalizePublishPlatforms(params.publishPlatforms, [
    "facebook",
  ]);

  if (params.autoPublish && targetPlatforms.length > 0) {
    const platLabels = targetPlatforms.map((p) => p.toUpperCase()).join(" + ");
    await reportLiveProgress(
      "publishing",
      95,
      videoUrl
        ? `Stage 6/6: Auto-posting 9:16 MP4 Reel to ${platLabels}...`
        : `Stage 5/5: Auto-posting to ${platLabels}...`,
      effective.configKey,
      effective.id
    );

    try {
      const uploadedVideo = videoLocalPath
        ? {
            buffer: await fs.readFile(videoLocalPath),
            filename: path.basename(videoLocalPath),
            mimeType: "video/mp4",
          }
        : undefined;

      const { outcomes, anySucceeded } = await publishPostToPlatforms({
        post: savedPost,
        platforms: targetPlatforms,
        uploadedVideo,
      });

      autoPublished = anySucceeded;

      for (const out of outcomes) {
        if (out.ok) {
          params.addLog(
            "info",
            `${out.platform.toUpperCase()} published successfully (${out.postUrl || out.platformPostId}).`
          );
        } else {
          params.addLog(
            "error",
            `${out.platform.toUpperCase()} publish failed: ${formatPipelineError(out.error)}`
          );
        }
      }

      const publishSummary = outcomes
        .map((out) =>
          out.ok
            ? `${out.platform.toUpperCase()}: Posted`
            : `${out.platform.toUpperCase()}: Failed (${formatPipelineError(out.error)})`
        )
        .join(" · ");
      if (publishSummary) {
        await reportLiveProgress(
          "publishing",
          98,
          publishSummary,
          effective.configKey,
          effective.id
        );
      }
    } catch (pubErr) {
      const msg = formatPipelineError(pubErr);
      params.addLog("error", `Auto-publish failed, queued as ready: ${msg}`);
    }
  }

  await AnalyzedSourcePost.findByIdAndUpdate(params.analyzedDocId, {
    $set: {
      pipelineStatus: "rewritten",
      generatedPostId: savedPost._id,
      lastRewrittenAt: new Date(),
    },
    $inc: { rewriteCount: 1 },
  });

  return {
    generatedPostId: String(savedPost._id),
    autoPublished,
  };
}

export async function rewriteExistingAnalyzedPost(
  analyzedPostId: string
): Promise<{ generatedPostId: string }> {
  await connectToDatabase();
  const analyzed = await AnalyzedSourcePost.findById(analyzedPostId);
  if (!analyzed) {
    throw new Error("Analyzed source post not found.");
  }

  const logs: string[] = [];
  const analysis: AgentAnalysisDTO = analyzed.agentAnalysis
    ? {
        isNoiseOrAd: Boolean(analyzed.agentAnalysis.isNoiseOrAd),
        worthinessScore: analyzed.agentAnalysis.worthinessScore ?? 75,
        coreTopic: analyzed.agentAnalysis.coreTopic || "Topic",
        hookPatternUsed: analyzed.agentAnalysis.hookPatternUsed || "Hook",
        emotionalTrigger: analyzed.agentAnalysis.emotionalTrigger || "Curiosity",
        whyItPerformed: analyzed.agentAnalysis.whyItPerformed || "",
        extractedKeywords: analyzed.agentAnalysis.extractedKeywords || [],
        recommendedAngle: analyzed.agentAnalysis.recommendedAngle || "",
      }
    : await analyzeRawPostWithGemini({
        platform: analyzed.platform,
        originalText: analyzed.originalText,
        metrics: analyzed.metrics,
      });

  const { generatedPostId } = await rewriteAndQueueAnalyzedPost({
    collectionId: analyzed.collectionId ? String(analyzed.collectionId) : undefined,
    analyzedDocId: String(analyzed._id),
    originalText: analyzed.originalText,
    analysis,
    targetPlatform: mapWatchlistToTargetPlatform(analyzed.platform),
    autoPublish: false,
    addLog: (_lvl, msg) => logs.push(msg),
  });

  return { generatedPostId };
}

export interface AutomationTrendConfig {
  area: string;
  lang: "en" | "hi";
  window: "1h" | "1d" | "7d";
  topic?: string;
  subreddit?: string;
  minScore?: number;
  fallbackToWatchlist?: boolean;
}

function slugifyArea(area: string): string {
  return (
    area
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "india"
  );
}

async function runLocalTrendsPipelineStage(params: {
  collectionId: string;
  configKey: string;
  trendConfig: AutomationTrendConfig;
  targetCount: number;
  forceAutoPublish: boolean;
  publishPlatforms: PublishTargetPlatform[];
  autoGenerateReels: boolean;
  highInteractionMode: boolean;
  targetLanguage?: ContentLanguage;
  targetTone?: string;
  addLog: (level: "info" | "warn" | "error", message: string) => void;
}): Promise<{
  sourcesScanned: number;
  newPostsFound: number;
  postsSkippedNoise: number;
  postsGenerated: number;
  postsAutoPublished: number;
  hadError: boolean;
}> {
  const area = (params.trendConfig.area || "India").trim() || "India";
  const lang: "en" | "hi" = params.trendConfig.lang === "en" ? "en" : "hi";
  const windowVal: "1h" | "1d" | "7d" =
    params.trendConfig.window === "1h" || params.trendConfig.window === "7d"
      ? params.trendConfig.window
      : "1d";
  const topic = (params.trendConfig.topic || "").trim();
  const subreddit = (params.trendConfig.subreddit || "").trim();
  const minScore = Math.max(
    0,
    Math.min(100, Math.round(Number(params.trendConfig.minScore ?? 60)))
  );
  const targetCount = Math.max(1, params.targetCount);
  const handle = `local-trends-radar-${slugifyArea(area)}`;

  let source = await TrackedSource.findOne({
    collectionId: params.collectionId,
    platform: "rss",
    handle,
  });

  if (!source) {
    source = await TrackedSource.create({
      collectionId: params.collectionId,
      name: `Local Trends Radar · ${area}`,
      platform: "rss",
      profileUrl: `https://news.google.com/search?q=${encodeURIComponent(
        [area, topic].filter(Boolean).join(" ")
      )}`,
      handle,
      category: "Local Trends Radar",
      isActive: false,
      autoRewrite: true,
      autoPublish: params.forceAutoPublish,
      publishPlatforms: params.publishPlatforms,
      minWorthinessScore: minScore,
    });
  }

  let newPostsFound = 0;
  let postsSkippedNoise = 0;
  let postsGenerated = 0;
  let postsAutoPublished = 0;

  try {
    params.addLog(
      "info",
      `Local Trends Stage 1: Scanning "${area}" (${lang.toUpperCase()} · ${windowVal}${
        topic ? ` · topic: ${topic}` : ""
      }${subreddit ? ` · r/${subreddit}` : ""}).`
    );
    await reportLiveProgress(
      "fetching",
      15,
      `Stage 1/5: Scanning Local Trends for "${area}" (${windowVal})...`,
      params.configKey,
      params.collectionId
    );

    const trendFeed = await fetchLocalTrends({
      area,
      lang,
      window: windowVal,
      topic: topic || undefined,
      subreddit: subreddit || undefined,
      forceRefresh: true,
    });

    if (trendFeed.warnings && trendFeed.warnings.length > 0) {
      params.addLog(
        "warn",
        `Local Trends partial warnings: ${trendFeed.warnings.slice(0, 2).join(" | ")}`
      );
    }

    if (!trendFeed.items || trendFeed.items.length === 0) {
      params.addLog(
        "warn",
        `No local trending stories found for "${area}" in window "${windowVal}".`
      );
      await TrackedSource.findByIdAndUpdate(source._id, {
        lastCheckedAt: new Date(),
        lastStatus: `No trends found (${area}, ${windowVal})`,
      });
      return {
        sourcesScanned: 1,
        newPostsFound: 0,
        postsSkippedNoise: 0,
        postsGenerated: 0,
        postsAutoPublished: 0,
        hadError: false,
      };
    }

    const candidateExternalIds = trendFeed.items.map((item) => `trend-${item.id}`);
    const existingDocs = await AnalyzedSourcePost.find({
      collectionId: params.collectionId,
      sourceId: source._id,
      externalPostId: { $in: candidateExternalIds },
    })
      .select("externalPostId")
      .lean();
    const seenIds = new Set(existingDocs.map((d) => d.externalPostId));

    const unseenItems = trendFeed.items.filter(
      (item) => !seenIds.has(`trend-${item.id}`)
    );

    const originLabels =
      Array.from(
        new Set(trendFeed.items.map((item) => item.originType))
      ).join(", ") || "RSS";
    params.addLog(
      "info",
      `Fetched ${trendFeed.items.length} trend(s) from ${originLabels} — ${unseenItems.length} fresh (${seenIds.size} already posted/analyzed).`
    );

    if (unseenItems.length === 0) {
      await TrackedSource.findByIdAndUpdate(source._id, {
        lastCheckedAt: new Date(),
        lastStatus: `All ${trendFeed.items.length} trends already processed`,
      });
      return {
        sourcesScanned: 1,
        newPostsFound: 0,
        postsSkippedNoise: 0,
        postsGenerated: 0,
        postsAutoPublished: 0,
        hadError: false,
      };
    }

    await reportLiveProgress(
      "analyzing",
      38,
      `Stage 2/5: Gemini ranking top viral trends for "${area}" (${Math.min(
        15,
        unseenItems.length
      )} fresh)...`,
      params.configKey,
      params.collectionId
    );

    const rankingPool = unseenItems.slice(0, 15);
    const aiPickResult = await pickTopViralTrendsWithAi({
      area,
      lang,
      items: rankingPool.map((item) => ({
        id: item.id,
        headline: item.headline,
        source: item.source,
        url: item.url,
      })),
    });

    const picks = aiPickResult.picks || [];
    const qualifiedPicks = picks.filter((p) => p.viralScore >= minScore);
    const skippedCount = Math.max(0, picks.length - qualifiedPicks.length);
    postsSkippedNoise += skippedCount;

    if (qualifiedPicks.length === 0) {
      const topScore = picks[0]?.viralScore ?? 0;
      params.addLog(
        "info",
        `No fresh trend met minimum viral score ${minScore}/100 (highest candidate: ${topScore}/100).`
      );
      await TrackedSource.findByIdAndUpdate(source._id, {
        lastCheckedAt: new Date(),
        lastStatus: `Top trend scored ${topScore}/100 (< min ${minScore})`,
      });
      return {
        sourcesScanned: 1,
        newPostsFound: picks.length,
        postsSkippedNoise,
        postsGenerated: 0,
        postsAutoPublished: 0,
        hadError: false,
      };
    }

    const itemById = new Map(rankingPool.map((item) => [item.id, item]));
    const selectedPicks = qualifiedPicks.slice(0, targetCount);

    params.addLog(
      "info",
      `Selected ${selectedPicks.length} viral trend(s) via ${aiPickResult.modelUsed} (min score ${minScore}).`
    );

    for (const pick of selectedPicks) {
      if (await isStopRequested(params.configKey)) {
        params.addLog("warn", "Automation stopped by user during Local Trends run.");
        break;
      }

      const matchedItem = pick.trendId ? itemById.get(pick.trendId) : undefined;
      const trendId =
        pick.trendId ||
        crypto
          .createHash("sha256")
          .update(`${pick.url || ""}:${pick.headline}`)
          .digest("hex")
          .slice(0, 12);
      const externalPostId = `trend-${trendId}`;

      const originalText = [
        `Trending in ${area}: ${pick.headline}`,
        pick.source ? `Source: ${pick.source}` : "",
        pick.hook ? `Hook Angle: ${pick.hook}` : "",
        pick.shortCaption ? `Context: ${pick.shortCaption}` : "",
        pick.whyNow ? `Why Trending Now: ${pick.whyNow}` : "",
        pick.videoAngle ? `Visual Angle: ${pick.videoAngle}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const analysis: AgentAnalysisDTO = {
        isNoiseOrAd: false,
        worthinessScore: pick.viralScore,
        coreTopic: pick.headline.slice(0, 100),
        hookPatternUsed: pick.hook ? "Local Breaking Hook" : "Curiosity Gap",
        emotionalTrigger: "Local Relevance & Urgency",
        whyItPerformed: pick.whyNow || `Trending locally in ${area}`,
        extractedKeywords: [area, topic, pick.source || ""]
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6),
        recommendedAngle:
          pick.videoAngle ||
          "Explain the impact quickly with a strong local hook and comment question.",
      };

      const analyzedDoc = await AnalyzedSourcePost.create({
        collectionId: params.collectionId,
        sourceId: source._id,
        platform: "rss",
        externalPostId,
        originalUrl: pick.url || matchedItem?.url || "",
        originalText,
        publishedAt: matchedItem?.publishedAt
          ? new Date(matchedItem.publishedAt)
          : new Date(),
        metrics: { likes: 0, comments: 0, shares: 0, views: 0 },
        agentAnalysis: analysis,
        pipelineStatus: "analyzed",
      });
      newPostsFound += 1;

      params.addLog(
        "info",
        `Trend #${pick.rank} (${pick.viralScore}/100): "${pick.headline.slice(
          0,
          90
        )}"`
      );

      const res = await rewriteAndQueueAnalyzedPost({
        collectionId: params.collectionId,
        configKey: params.configKey,
        analyzedDocId: String(analyzedDoc._id),
        originalText,
        analysis,
        targetPlatform: mapWatchlistToTargetPlatform("rss", params.forceAutoPublish),
        targetLanguage: params.targetLanguage,
        targetTone: params.targetTone,
        autoPublish: params.forceAutoPublish,
        publishPlatforms: params.publishPlatforms,
        autoGenerateReels: params.autoGenerateReels,
        highInteractionPolish: params.highInteractionMode,
        addLog: params.addLog,
      });

      postsGenerated += 1;
      if (res.autoPublished) postsAutoPublished += 1;
    }

    await TrackedSource.findByIdAndUpdate(source._id, {
      lastCheckedAt: new Date(),
      lastStatus: `Local Trends (${area}): ${postsGenerated} generated, ${postsAutoPublished} posted`,
      $inc: { postsAnalyzedCount: newPostsFound },
    });

    return {
      sourcesScanned: 1,
      newPostsFound,
      postsSkippedNoise,
      postsGenerated,
      postsAutoPublished,
      hadError: false,
    };
  } catch (err) {
    const msg = formatPipelineError(err);
    params.addLog("error", `Local Trends Radar error (${area}): ${msg}`);
    await TrackedSource.findByIdAndUpdate(source._id, {
      lastCheckedAt: new Date(),
      lastStatus: `Error: ${msg.slice(0, 120)}`,
    });
    return {
      sourcesScanned: 1,
      newPostsFound,
      postsSkippedNoise,
      postsGenerated,
      postsAutoPublished,
      hadError: true,
    };
  }
}

export async function runAgentPipeline(options: {
  collectionId?: string;
  configKey?: string;
  triggerType: "manual" | "cron";
  sourceId?: string;
  onlyDueSources?: boolean;
  contentSourceMode?: "watchlist" | "local_trends" | "hybrid";
  trendConfig?: AutomationTrendConfig;
  highInteractionMode?: boolean;
  maxPostsPerRun?: number;
  forceAutoPublish?: boolean;
  publishPlatforms?: PublishTargetPlatform[];
  autoGenerateReels?: boolean;
  targetLanguage?: ContentLanguage;
  targetTone?: string;
  pastedPost?: {
    sourceName?: string;
    platform: WatchlistPlatform;
    text: string;
    originalUrl?: string;
  };
}) {
  await connectToDatabase();

  if (!isGeminiConfigured()) {
    throw new Error(
      "GEMINI_API_KEY is missing. Add your Gemini API key in .env.local to run the AI Agent."
    );
  }

  const effective = options.collectionId && options.configKey
    ? { id: options.collectionId, configKey: options.configKey }
    : await resolveEffectiveCollection(options.collectionId);

  const pendingLogs: IAgentRunLogEntry[] = [];
  const errorMessages: string[] = [];
  const warningMessages: string[] = [];
  let sourcesScanned = 0;
  let newPostsFound = 0;
  let postsSkippedNoise = 0;
  let postsGenerated = 0;
  let postsAutoPublished = 0;
  let hadError = false;

  const runLog = await AgentRunLog.create({
    collectionId: effective.id,
    triggerType: options.triggerType,
    status: "running",
    sourcesScanned: 0,
    newPostsFound: 0,
    postsSkippedNoise: 0,
    postsGenerated: 0,
    postsAutoPublished: 0,
    logs: [{ timestamp: new Date(), level: "info", message: "Agent run initialized." }],
    startedAt: new Date(),
  });

  const flushPendingLogs = async () => {
    if (pendingLogs.length === 0) return;
    const batch = pendingLogs.splice(0, pendingLogs.length);
    try {
      await AgentRunLog.findByIdAndUpdate(runLog._id, {
        $push: { logs: { $each: batch } },
      });
    } catch {
      // ignore non-fatal live log stream error
    }
  };

  const addLog = (level: "info" | "warn" | "error", message: string) => {
    const entry: IAgentRunLogEntry = { timestamp: new Date(), level, message };
    pendingLogs.push(entry);
    if (level === "error") {
      hadError = true;
      errorMessages.push(message);
    } else if (level === "warn") {
      warningMessages.push(message);
    }
    void flushPendingLogs();
  };

  try {
    // Mode A: Instant "Test with Pasted Post or URL" full pipeline
    if (options.pastedPost) {
      let resolvedPlatform = options.pastedPost.platform;
      let resolvedText = options.pastedPost.text?.trim() || "";
      let resolvedUrl = options.pastedPost.originalUrl?.trim() || "";
      let resolvedSourceName = options.pastedPost.sourceName || "Pasted Competitor Post";
      let resolvedMetrics = { likes: 0, comments: 0, shares: 0, views: 0 };

      if (!resolvedText && resolvedUrl) {
        addLog("info", `Extracting post from URL: ${resolvedUrl}`);
        const extracted = await extractSinglePostFromUrl(resolvedUrl);
        resolvedPlatform = extracted.platform;
        resolvedText = extracted.text;
        resolvedUrl = extracted.url;
        resolvedMetrics = extracted.metrics;
        if (!options.pastedPost.sourceName && extracted.authorName) {
          resolvedSourceName = extracted.authorName;
        }
        addLog(
          "info",
          `Extracted ${resolvedPlatform} post (${resolvedText.length} chars) via ${extracted.provider}.`
        );
      }

      if (!resolvedText) {
        throw new Error("Please paste post text or a valid public post URL.");
      }

      addLog("info", `Running full pipeline on ${resolvedPlatform} post.`);

      let source = await TrackedSource.findOne({
        collectionId: effective.id,
        platform: resolvedPlatform,
        handle: "manual-paste-inbox",
      });
      if (!source) {
        source = await TrackedSource.create({
          collectionId: effective.id,
          name: resolvedSourceName,
          platform: resolvedPlatform,
          profileUrl: resolvedUrl || "https://postlok.local/paste",
          handle: "manual-paste-inbox",
          category: "Manual Test",
          isActive: false,
          autoRewrite: true,
          autoPublish: false,
          minWorthinessScore: 50,
        });
      }

      const externalPostId = `paste-${crypto
        .createHash("sha256")
        .update(resolvedText)
        .digest("hex")
        .slice(0, 16)}-${Date.now()}`;

      sourcesScanned = 1;
      await reportLiveProgress(
        "analyzing",
        30,
        "Stage 2/5: Gemini analyzing pasted post...",
        effective.configKey,
        effective.id
      );

      const analysis = await analyzeRawPostWithGemini({
        platform: resolvedPlatform,
        originalText: resolvedText,
        metrics: resolvedMetrics,
      });
      newPostsFound = 1;

      const isNoise = analysis.isNoiseOrAd;
      const analyzedDoc = await AnalyzedSourcePost.create({
        collectionId: effective.id,
        sourceId: source._id,
        platform: resolvedPlatform,
        externalPostId,
        originalUrl: resolvedUrl,
        originalText: resolvedText,
        publishedAt: new Date(),
        metrics: resolvedMetrics,
        agentAnalysis: analysis,
        pipelineStatus: isNoise ? "skipped_noise" : "analyzed",
      });

      addLog(
        "info",
        `Triage score: ${analysis.worthinessScore}/100 | Noise/Ad: ${isNoise} | Topic: "${analysis.coreTopic}"`
      );

      if (isNoise) {
        postsSkippedNoise += 1;
        addLog("warn", "Post flagged as ad/noise during Stage 2 triage.");
      } else {
        const res = await rewriteAndQueueAnalyzedPost({
          collectionId: effective.id,
          configKey: effective.configKey,
          analyzedDocId: String(analyzedDoc._id),
          originalText: analyzedDoc.originalText,
          analysis,
          targetPlatform: mapWatchlistToTargetPlatform(
            resolvedPlatform,
            Boolean(options.forceAutoPublish)
          ),
          targetLanguage: options.targetLanguage,
          targetTone: options.targetTone,
          autoPublish: Boolean(options.forceAutoPublish),
          publishPlatforms: normalizePublishPlatforms(options.publishPlatforms, [
            "facebook",
          ]),
          autoGenerateReels: options.autoGenerateReels ?? true,
          highInteractionPolish: options.highInteractionMode ?? true,
          addLog,
        });
        postsGenerated += 1;
        if (res.autoPublished) postsAutoPublished += 1;
      }

      await TrackedSource.findByIdAndUpdate(source._id, {
        $inc: { postsAnalyzedCount: 1 },
        lastCheckedAt: new Date(),
        lastStatus: "Pasted post analyzed",
      });
    } else {
      // Mode B: Watchlist / Local Trends / Smart Hybrid
      const effectiveMode = options.sourceId
        ? "watchlist"
        : options.contentSourceMode || "watchlist";
      const runCap = Math.max(
        1,
        options.maxPostsPerRun ?? (options.highInteractionMode ? 2 : 5)
      );
      const resolvedTrendConfig: AutomationTrendConfig = options.trendConfig || {
        area: "India",
        lang: "hi",
        window: "1d",
        minScore: 60,
        fallbackToWatchlist: true,
      };
      const normalizedPlatforms = normalizePublishPlatforms(
        options.publishPlatforms,
        ["facebook"]
      );

      let shouldRunWatchlist =
        effectiveMode === "watchlist" || effectiveMode === "hybrid";

      if (effectiveMode === "local_trends") {
        addLog(
          "info",
          `Content Source Mode: Local Trends Radar (${resolvedTrendConfig.area}).`
        );
        const trendRes = await runLocalTrendsPipelineStage({
          collectionId: effective.id,
          configKey: effective.configKey,
          trendConfig: resolvedTrendConfig,
          targetCount: runCap,
          forceAutoPublish: Boolean(options.forceAutoPublish),
          publishPlatforms: normalizedPlatforms,
          autoGenerateReels: options.autoGenerateReels ?? true,
          highInteractionMode: options.highInteractionMode ?? true,
          targetLanguage: options.targetLanguage,
          targetTone: options.targetTone,
          addLog,
        });
        sourcesScanned += trendRes.sourcesScanned;
        newPostsFound += trendRes.newPostsFound;
        postsSkippedNoise += trendRes.postsSkippedNoise;
        postsGenerated += trendRes.postsGenerated;
        postsAutoPublished += trendRes.postsAutoPublished;
        if (trendRes.hadError) hadError = true;

        if (
          trendRes.postsGenerated === 0 &&
          resolvedTrendConfig.fallbackToWatchlist !== false &&
          !(await isStopRequested(effective.configKey))
        ) {
          addLog(
            "info",
            "No fresh qualifying local trends generated; falling back to active Watchlist sources."
          );
          shouldRunWatchlist = true;
        }
      }

      if (shouldRunWatchlist) {
        const query: Record<string, unknown> = options.sourceId
          ? { _id: options.sourceId, collectionId: effective.id }
          : { isActive: true, collectionId: effective.id };

        const candidates = await TrackedSource.find(query).sort({
          lastCheckedAt: 1,
          createdAt: -1,
        });
        const now = Date.now();

        const dueSources: ITrackedSource[] = options.onlyDueSources
          ? candidates.filter((s) => {
              if (!s.lastCheckedAt) return true;
              const elapsedMs = now - new Date(s.lastCheckedAt).getTime();
              return elapsedMs >= (s.checkIntervalHours || 6) * 60 * 60 * 1000;
            })
          : candidates;

        if (dueSources.length === 0) {
          addLog("info", "No active or due watchlist sources found to scan.");
        }

        for (const source of dueSources) {
        if (await isStopRequested(effective.configKey)) {
          addLog("warn", "Automation stopped by user.");
          break;
        }
        sourcesScanned += 1;
        addLog("info", `Stage 1: Fetching ${source.platform} feed for "${source.name}" (@${source.handle}).`);
        await reportLiveProgress(
          "fetching",
          15,
          `Stage 1/5: Scanning "${source.name}" (${source.platform})...`,
          effective.configKey,
          effective.id
        );

        try {
          const { posts, providerUsed, note } = await fetchPostsForSource({
            sourceName: source.name,
            platform: source.platform,
            profileUrl: source.profileUrl,
            handle: source.handle,
            category: source.category,
          });

          if (note) addLog("info", note);
          addLog("info", `Fetched ${posts.length} posts via ${providerUsed}.`);

          await reportLiveProgress(
            "analyzing",
            35,
            `Stage 2/5: Analyzing posts from "${source.name}"...`,
            effective.configKey,
            effective.id
          );

          let sourceAnalyzed = 0;
          const highInteractionCandidates: Array<{
            analyzedDocId: string;
            originalText: string;
            analysis: AgentAnalysisDTO;
            priority: number;
            shouldPublish: boolean;
            freshRotationNote?: string;
          }> = [];
          const shouldPublishForSource = Boolean(
            source.autoPublish || options.forceAutoPublish
          );
          const canRewriteForSource = Boolean(
            source.autoRewrite || options.forceAutoPublish
          );

          const cap = options.maxPostsPerRun ?? (options.highInteractionMode ? 2 : 5);
          const maxTriagePerSource = Math.max(4, cap * 2);

          const unseenItems: ScrapedPostItem[] = [];
          for (let itemIdx = 0; itemIdx < posts.length; itemIdx++) {
            if (unseenItems.length >= maxTriagePerSource) break;
            const item = posts[itemIdx];
            const existing = await AnalyzedSourcePost.findOne({
              sourceId: source._id,
              externalPostId: item.externalPostId,
            }).lean();
            if (!existing) {
              unseenItems.push(item);
            }
          }

          // Filter obvious shorts/promo noise locally with 0 AI tokens first
          const aiBatchItems: ScrapedPostItem[] = [];
          for (const item of unseenItems) {
            const localNoise = quickHeuristicNoiseCheck(item.originalText);
            if (localNoise) {
              newPostsFound += 1;
              sourceAnalyzed += 1;
              postsSkippedNoise += 1;
              await AnalyzedSourcePost.create({
                collectionId: effective.id,
                sourceId: source._id,
                platform: source.platform,
                externalPostId: item.externalPostId,
                originalUrl: item.originalUrl,
                originalText: item.originalText,
                publishedAt: item.publishedAt,
                metrics: item.metrics,
                agentAnalysis: localNoise,
                pipelineStatus: "skipped_noise",
              });
              addLog(
                "info",
                `Skipped noise/short locally with 0 tokens (${item.externalPostId}).`
              );
            } else {
              aiBatchItems.push(item);
            }
          }

          if (aiBatchItems.length > 0) {
            await reportLiveProgress(
              "analyzing",
              45,
              `Stage 2/5: Compact JSON scoring ${aiBatchItems.length} post(s) from "${source.name}" in 1 Gemini call...`,
              effective.configKey,
              effective.id
            );

            const analyses = await analyzeBatchPostsWithGemini({
              platform: source.platform,
              items: aiBatchItems,
            });

            for (let idx = 0; idx < aiBatchItems.length; idx++) {
              const item = aiBatchItems[idx];
              const analysis = analyses[idx];
              newPostsFound += 1;
              sourceAnalyzed += 1;

              const belowThreshold =
                analysis.isNoiseOrAd ||
                analysis.worthinessScore < (source.minWorthinessScore ?? 70);

              const analyzedDoc = await AnalyzedSourcePost.create({
                collectionId: effective.id,
                sourceId: source._id,
                platform: source.platform,
                externalPostId: item.externalPostId,
                originalUrl: item.originalUrl,
                originalText: item.originalText,
                publishedAt: item.publishedAt,
                metrics: item.metrics,
                agentAnalysis: analysis,
                pipelineStatus: analysis.isNoiseOrAd ? "skipped_noise" : "analyzed",
              });

              if (analysis.isNoiseOrAd) {
                postsSkippedNoise += 1;
                addLog(
                  "info",
                  `Skipped ad/noise post (${item.externalPostId}) — score ${analysis.worthinessScore}/100.`
                );
                continue;
              }

              const priority = computeInteractionPriority(
                item.metrics,
                analysis.worthinessScore
              );
              addLog(
                "info",
                `Scored ${analysis.worthinessScore}/100 | Interaction priority ${priority} ("${analysis.coreTopic}").`
              );

              if (!belowThreshold && canRewriteForSource) {
                highInteractionCandidates.push({
                  analyzedDocId: String(analyzedDoc._id),
                  originalText: item.originalText,
                  analysis,
                  priority,
                  shouldPublish: shouldPublishForSource,
                });
              }
            }
          }

          // Tier 2: If no brand-new posts appeared in this interval, pick pending un-rewritten analyzed posts
          if (canRewriteForSource && highInteractionCandidates.length < cap) {
            const existingIds = highInteractionCandidates.map((c) => c.analyzedDocId);
            const backlogDocs = await AnalyzedSourcePost.find({
              sourceId: source._id,
              pipelineStatus: "analyzed",
              generatedPostId: null,
              "agentAnalysis.isNoiseOrAd": { $ne: true },
              ...(existingIds.length > 0 ? { _id: { $nin: existingIds } } : {}),
            })
              .sort({ "agentAnalysis.worthinessScore": -1, createdAt: -1 })
              .limit(cap - highInteractionCandidates.length)
              .lean();

            for (const b of backlogDocs) {
              if (!b.agentAnalysis) continue;
              const score = b.agentAnalysis.worthinessScore ?? 0;
              if (score < Math.min(50, source.minWorthinessScore ?? 65)) continue;
              highInteractionCandidates.push({
                analyzedDocId: String(b._id),
                originalText: b.originalText,
                analysis: {
                  isNoiseOrAd: false,
                  worthinessScore: score,
                  coreTopic: b.agentAnalysis.coreTopic || "Topic",
                  hookPatternUsed: b.agentAnalysis.hookPatternUsed || "Hook",
                  emotionalTrigger: b.agentAnalysis.emotionalTrigger || "Curiosity",
                  whyItPerformed: b.agentAnalysis.whyItPerformed || "",
                  extractedKeywords: b.agentAnalysis.extractedKeywords || [],
                  recommendedAngle: b.agentAnalysis.recommendedAngle || "",
                },
                priority: computeInteractionPriority(
                  b.metrics || { likes: 0, comments: 0, shares: 0, views: 0 },
                  score
                ),
                shouldPublish: shouldPublishForSource,
              });
            }
            if (backlogDocs.length > 0) {
              addLog(
                "info",
                `Picked ${backlogDocs.length} un-rewritten backlog post(s) from "${source.name}".`
              );
            }
          }

          // Tier 3: Rotate to the least-rewritten / oldest-rewritten post when no new posts appeared
          if (canRewriteForSource && highInteractionCandidates.length === 0) {
            const topExisting = await AnalyzedSourcePost.findOne({
              sourceId: source._id,
              pipelineStatus: "rewritten",
              "agentAnalysis.isNoiseOrAd": { $ne: true },
            })
              .sort({
                rewriteCount: 1,
                lastRewrittenAt: 1,
                "agentAnalysis.worthinessScore": -1,
                createdAt: 1,
              })
              .lean();

            if (topExisting?.agentAnalysis) {
              addLog(
                "info",
                `No brand-new posts since last sweep; generating 1 fresh contrarian angle from top topic "${topExisting.agentAnalysis.coreTopic}".`
              );
              highInteractionCandidates.push({
                analyzedDocId: String(topExisting._id),
                originalText: topExisting.originalText,
                analysis: {
                  isNoiseOrAd: false,
                  worthinessScore: topExisting.agentAnalysis.worthinessScore ?? 75,
                  coreTopic: topExisting.agentAnalysis.coreTopic || "Topic",
                  hookPatternUsed: topExisting.agentAnalysis.hookPatternUsed || "Hook",
                  emotionalTrigger:
                    topExisting.agentAnalysis.emotionalTrigger || "Curiosity",
                  whyItPerformed: topExisting.agentAnalysis.whyItPerformed || "",
                  extractedKeywords:
                    topExisting.agentAnalysis.extractedKeywords || [],
                  recommendedAngle:
                    topExisting.agentAnalysis.recommendedAngle || "",
                },
                priority: topExisting.agentAnalysis.worthinessScore ?? 75,
                shouldPublish: shouldPublishForSource,
                freshRotationNote:
                  "Take a completely fresh angle, opening story, and framework distinct from previous posts on this topic.",
              });
            }
          }

          // Rank highest-interaction posts first and take top N
          highInteractionCandidates.sort((a, b) => b.priority - a.priority);
          const selectedCandidates = highInteractionCandidates.slice(
            0,
            Math.max(1, cap)
          );

          for (const candidate of selectedCandidates) {
            if (await isStopRequested(effective.configKey)) {
              addLog("warn", "Automation stopped by user before rewriting next post.");
              break;
            }
            const targetPlat = mapWatchlistToTargetPlatform(
              source.platform,
              candidate.shouldPublish
            );
            const res = await rewriteAndQueueAnalyzedPost({
              collectionId: effective.id,
              configKey: effective.configKey,
              analyzedDocId: candidate.analyzedDocId,
              originalText: candidate.originalText,
              analysis: candidate.analysis,
              targetPlatform: targetPlat,
              targetLanguage: options.targetLanguage,
              targetTone: options.targetTone,
              autoPublish: candidate.shouldPublish,
              publishPlatforms:
                source.publishPlatforms && source.publishPlatforms.length > 0
                  ? normalizePublishPlatforms(source.publishPlatforms, ["facebook"])
                  : normalizePublishPlatforms(options.publishPlatforms, ["facebook"]),
              autoGenerateReels: options.autoGenerateReels ?? true,
              highInteractionPolish: options.highInteractionMode ?? true,
              freshRotationNote: candidate.freshRotationNote,
              addLog,
            });
            postsGenerated += 1;
            if (res.autoPublished) postsAutoPublished += 1;
          }

          await TrackedSource.findByIdAndUpdate(source._id, {
            lastCheckedAt: new Date(),
            lastStatus: `Scanned via ${providerUsed} (${sourceAnalyzed} new)`,
            $inc: { postsAnalyzedCount: sourceAnalyzed },
          });
        } catch (srcErr) {
          hadError = true;
          const msg = formatPipelineError(srcErr);
          addLog("error", `Error scanning "${source.name}": ${msg}`);
          await reportLiveProgress(
            "failed",
            Math.max(20, Math.min(92, Math.round((sourcesScanned / Math.max(1, dueSources.length)) * 85))),
            `Error scanning "${source.name}": ${msg}`,
            effective.configKey,
            effective.id
          );
          await TrackedSource.findByIdAndUpdate(source._id, {
            lastCheckedAt: new Date(),
            lastStatus: `Error: ${msg.slice(0, 120)}`,
          });
        }
      }
      }

      if (
        effectiveMode === "hybrid" &&
        postsGenerated < runCap &&
        !(await isStopRequested(effective.configKey))
      ) {
        const remaining = runCap - postsGenerated;
        addLog(
          "info",
          `Smart Hybrid: Watchlist produced ${postsGenerated}/${runCap} post(s). Topping up with ${remaining} fresh Local Trend(s).`
        );
        const trendRes = await runLocalTrendsPipelineStage({
          collectionId: effective.id,
          configKey: effective.configKey,
          trendConfig: resolvedTrendConfig,
          targetCount: remaining,
          forceAutoPublish: Boolean(options.forceAutoPublish),
          publishPlatforms: normalizedPlatforms,
          autoGenerateReels: options.autoGenerateReels ?? true,
          highInteractionMode: options.highInteractionMode ?? true,
          targetLanguage: options.targetLanguage,
          targetTone: options.targetTone,
          addLog,
        });
        sourcesScanned += trendRes.sourcesScanned;
        newPostsFound += trendRes.newPostsFound;
        postsSkippedNoise += trendRes.postsSkippedNoise;
        postsGenerated += trendRes.postsGenerated;
        postsAutoPublished += trendRes.postsAutoPublished;
        if (trendRes.hadError) hadError = true;
      }
    }

    const finalStatus = hadError
      ? postsGenerated > 0
        ? "partial_error"
        : "failed"
      : "completed";

    const firstErrorSummary = errorMessages[0] || "Automation completed with errors.";
    const liveEndStage: LiveAutomationStage =
      finalStatus === "failed"
        ? "failed"
        : finalStatus === "partial_error"
          ? "partial_error"
          : "completed";

    const liveEndMessage =
      finalStatus === "failed"
        ? `Error: ${firstErrorSummary}`
        : finalStatus === "partial_error"
          ? `Done with error (${postsGenerated} rewritten, ${postsAutoPublished} auto-posted): ${firstErrorSummary}`
          : warningMessages.length > 0
            ? `Done (${warningMessages.length} warning): ${postsGenerated} rewritten, ${postsAutoPublished} auto-posted.`
            : `Done: ${postsGenerated} rewritten, ${postsAutoPublished} auto-posted.`;

    await reportLiveProgress(
      liveEndStage,
      100,
      liveEndMessage,
      effective.configKey,
      effective.id
    );

    const remainingLogs = pendingLogs.splice(0, pendingLogs.length);
    const updatedLog = await AgentRunLog.findByIdAndUpdate(
      runLog._id,
      {
        status: finalStatus,
        sourcesScanned,
        newPostsFound,
        postsSkippedNoise,
        postsGenerated,
        postsAutoPublished,
        ...(remainingLogs.length > 0
          ? { $push: { logs: { $each: remainingLogs } } }
          : {}),
        completedAt: new Date(),
      },
      { new: true }
    ).lean();

    return updatedLog;
  } catch (fatalErr) {
    const msg = formatPipelineError(fatalErr);
    addLog("error", msg);
    await reportLiveProgress(
      "failed",
      100,
      `Error: ${msg}`,
      effective.configKey,
      effective.id
    );
    const remainingLogs = pendingLogs.splice(0, pendingLogs.length);
    const failedLog = await AgentRunLog.findByIdAndUpdate(
      runLog._id,
      {
        status: "failed",
        sourcesScanned,
        newPostsFound,
        postsSkippedNoise,
        postsGenerated,
        postsAutoPublished,
        ...(remainingLogs.length > 0
          ? { $push: { logs: { $each: remainingLogs } } }
          : {}),
        completedAt: new Date(),
      },
      { new: true }
    ).lean();

    return failedLog;
  }
}

export type ScrapedItemAlias = ScrapedPostItem;
