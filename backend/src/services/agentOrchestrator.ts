import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "@google/genai";
import {
  AI_MODELS,
  type AspectRatio,
  type ContentLanguage,
  type ImageStyle,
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
    : "No metrics";

  const { data } = await generateStructuredJson<AgentAnalysisDTO>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction: `Social Content Analyst. Score scraped post (worthinessScore 0-100, isNoiseOrAd true if promo/spam/filler), identify hookPatternUsed, emotionalTrigger, 4-6 high-reach extractedKeywords, and 1 fresh contrarian/story recommendedAngle.`,
    prompt: `${params.platform} | ${metricsStr}\n"""\n${params.originalText.trim().slice(0, 750)}\n"""`,
    responseSchema: TRIAGE_RESPONSE_SCHEMA,
    temperature: 0.35,
    maxOutputTokens: 450,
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

  // Stage 3: Unique Rewrite (gemini-4-hydrogen with fallback)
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
  });

  if (
    params.highInteractionPolish &&
    (generated.analytics.hookScore < 76 || generated.analytics.humanFeelScore < 80)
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

  // Stage 4: Visual Generation (5× Cloudflare 9:16 Scenes when Reels mode enabled)
  await reportLiveProgress(
    "imaging",
    72,
    wantReels
      ? "Stage 4/6: Generating 5 distinct Cloudflare 9:16 scene visuals..."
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
        accentColor: generated.videoPlan.videoAccentColor,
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
            `Auto-published to ${out.platform.toUpperCase()} (${out.postUrl || out.platformPostId}).`
          );
        } else {
          params.addLog(
            "warn",
            `${out.platform.toUpperCase()} auto-publish skipped/failed: ${out.error}`
          );
        }
      }
    } catch (pubErr) {
      const msg = pubErr instanceof Error ? pubErr.message : "Publish failed";
      params.addLog("warn", `Auto-publish failed, queued as ready: ${msg}`);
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

export async function runAgentPipeline(options: {
  collectionId?: string;
  configKey?: string;
  triggerType: "manual" | "cron";
  sourceId?: string;
  onlyDueSources?: boolean;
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

  const entries: IAgentRunLogEntry[] = [];
  const addLog = (level: "info" | "warn" | "error", message: string) => {
    entries.push({ timestamp: new Date(), level, message });
  };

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

  let sourcesScanned = 0;
  let newPostsFound = 0;
  let postsSkippedNoise = 0;
  let postsGenerated = 0;
  let postsAutoPublished = 0;
  let hadError = false;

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
      newPostsFound = 1;

      const analysis = await analyzeRawPostWithGemini({
        platform: resolvedPlatform,
        originalText: resolvedText,
        metrics: resolvedMetrics,
      });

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
      // Mode B: Watchlist scanning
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

          for (const item of posts) {
            if (sourceAnalyzed >= maxTriagePerSource) {
              break;
            }
            const existing = await AnalyzedSourcePost.findOne({
              sourceId: source._id,
              externalPostId: item.externalPostId,
            }).lean();

            if (existing) {
              continue;
            }

            newPostsFound += 1;
            sourceAnalyzed += 1;

            // Stage 2: Triage & Score (gemini-3.5-flash-lite)
            const analysis = await analyzeRawPostWithGemini({
              platform: source.platform,
              originalText: item.originalText,
              metrics: item.metrics,
            });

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
          const msg = srcErr instanceof Error ? srcErr.message : "Source error";
          addLog("error", `Error scanning "${source.name}": ${msg}`);
          await TrackedSource.findByIdAndUpdate(source._id, {
            lastCheckedAt: new Date(),
            lastStatus: `Error: ${msg.slice(0, 120)}`,
          });
        }
      }
    }

    const finalStatus = hadError
      ? postsGenerated > 0 || newPostsFound > 0
        ? "partial_error"
        : "failed"
      : "completed";

    await reportLiveProgress(
      finalStatus === "failed" ? "failed" : "completed",
      100,
      `Done: ${postsGenerated} rewritten, ${postsAutoPublished} auto-posted.`,
      effective.configKey,
      effective.id
    );

    const updatedLog = await AgentRunLog.findByIdAndUpdate(
      runLog._id,
      {
        status: finalStatus,
        sourcesScanned,
        newPostsFound,
        postsSkippedNoise,
        postsGenerated,
        postsAutoPublished,
        $push: { logs: { $each: entries } },
        completedAt: new Date(),
      },
      { new: true }
    ).lean();

    return updatedLog;
  } catch (fatalErr) {
    const msg = fatalErr instanceof Error ? fatalErr.message : "Fatal pipeline error";
    addLog("error", msg);
    await reportLiveProgress(
      "failed",
      100,
      `Error: ${msg}`,
      effective.configKey,
      effective.id
    );
    const failedLog = await AgentRunLog.findByIdAndUpdate(
      runLog._id,
      {
        status: "failed",
        sourcesScanned,
        newPostsFound,
        postsSkippedNoise,
        postsGenerated,
        postsAutoPublished,
        $push: { logs: { $each: entries } },
        completedAt: new Date(),
      },
      { new: true }
    ).lean();

    return failedLog;
  }
}

export type ScrapedItemAlias = ScrapedPostItem;
